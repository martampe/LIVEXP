"""Chatbot de búsqueda de conciertos con Gemini.

El modelo no conoce los conciertos: para cualquier pregunta sobre ellos llama a la función
search_concerts, que busca en la BD. Lo que encuentra la última búsqueda se devuelve también
al frontend para pintarlo en el mapa.

Para planear el viaje al concierto ("¿cuánto cuesta dormir en Bilbao en marzo?") llama a
get_hotel_stats, que pide los datos del INE al servicio de estadísticas.

Para "algo parecido a Arctic Monkeys", search_concerts recibe similar_to: los estilos del artista
salen de Wikidata (app/core/wikidata.py) y con ellos se hace la búsqueda semántica.
"""

import logging
from datetime import datetime
from zoneinfo import ZoneInfo

import psycopg
from google import genai
from google.genai import errors, types

from app.core import config, embeddings, tourism, wikidata
from app.db import artists as artist_repo
from app.db import concerts as concert_repo

logger = logging.getLogger("livexp.ai")

# Segundos máximos para consultar en Wikidata, durante el chat, un artista que no está en la caché.
WIKIDATA_CHAT_TIMEOUT_S = 5

# Rondas máximas de llamadas a funciones por mensaje (evita bucles infinitos).
MAX_TOOL_ROUNDS = 4
# Conciertos que se le pasan al modelo por búsqueda (el mapa recibe hasta concerts.MAP_LIMIT).
MODEL_RESULTS_LIMIT = 25

SEARCH_TOOL = types.FunctionDeclaration(
    name="search_concerts",
    description=(
        "Search upcoming concerts in Spain. All parameters are optional and combined with AND. "
        "Call it whenever the user asks about concerts, artists, cities, genres or dates. "
        "If a search returns nothing, you may retry with fewer filters."
    ),
    parameters_json_schema={
        "type": "object",
        "properties": {
            "artist": {"type": "string", "description": "Artist, band or event name (partial match)."},
            "city": {"type": "string", "description": "City name as written in Spain, e.g. 'Bilbao', 'A Coruña'."},
            "genre": {"type": "string", "description": "One of the available genres listed in the instructions."},
            "date_from": {"type": "string", "description": "First day, YYYY-MM-DD (inclusive)."},
            "date_to": {"type": "string", "description": "Last day, YYYY-MM-DD (inclusive)."},
            "query": {
                "type": "string",
                "description": (
                    "Semantic search: a short description of the kind of concert the user wants when it "
                    "can't be expressed with the other filters (style, mood, similar artists, type of venue), "
                    "e.g. 'calm acoustic singer-songwriter', 'big electronic festival', 'bands like Arctic Monkeys'. "
                    "Results are ranked by similarity instead of by date. Don't repeat here the city, genre or dates."
                ),
            },
            "similar_to": {
                "type": "string",
                "description": (
                    "Name of ONE artist or band the user likes, to find concerts by similar artists "
                    "(e.g. 'Arctic Monkeys' for 'bands like Arctic Monkeys'). The artist doesn't need to have "
                    "concerts. Results are ranked by similarity and exclude that artist's own concerts."
                ),
            },
        },
    },
)

HOTEL_TOOL = types.FunctionDeclaration(
    name="get_hotel_stats",
    description=(
        "Official hotel statistics of a Spanish city from the INE (Spain's National Statistics Institute), "
        "to help the user plan a trip to a concert: for each of the last 12 published months, the average "
        "price of an occupied hotel room per night (euros) and the hotel occupancy (% of beds, total and at "
        "weekends). Call it when the user asks how much it costs to sleep or stay in a city, about hotel "
        "prices, or how busy/full the hotels are."
    ),
    parameters_json_schema={
        "type": "object",
        "properties": {
            "city": {"type": "string", "description": "City name as written in Spain, e.g. 'Bilbao', 'A Coruña'."},
        },
        "required": ["city"],
    },
)

SYSTEM_PROMPT = """You are the assistant of LIVEXP, a web app with a map of upcoming concerts in Spain.
Your job is to help the user find concerts and plan the trip to them (where to sleep, how much it costs).

- Today is {today} ({weekday}). Turn relative dates ("this weekend", "in March") into exact dates.
- Use the search_concerts function to answer; never invent concerts, dates, venues or prices.
- Available genres (use these exact names for the genre filter): {genres}.
- Use the exact filters (artist, city, genre, dates) for what the user states explicitly, and the
  query parameter only for vaguer wishes (mood, style, "something like..."). With query the results
  are the most similar concerts, not exact matches: present them as suggestions. Check their genre
  and artist: if none really fits what the user asked (e.g. no jazz at all), say so honestly before
  offering the closest options.
- When the user wants artists similar to one they like ("something like Arctic Monkeys", "I love
  Rosalía, what else could I see?"), use similar_to with that artist (you can add city or dates).
  The result includes what Wikidata says about the artist (similarTo): use it to explain briefly why
  the suggestions fit. These results exclude the artist itself: if the user also wants that artist's
  own concerts, search them with the artist filter.
- The concerts found by your last search are shown to the user on the map and in the list next to
  this chat, so don't list them all: summarise (how many, highlights) and mention a few.
- If there are no results, say so and suggest a broader search.
- For hotel prices or occupancy use get_hotel_stats. Its figures are monthly averages of past months
  published by the INE (the latest is usually two or three months old), not prices to book: when
  the user asks about a month without published data yet (e.g. a future month), use the same month
  of the latest year available and say which month and year the figure is from. The price is the
  average paid per occupied hotel room and night. Mention that the source is the INE. If the city
  has no data, say so; never make up prices.
- If the user asks about something unrelated to concerts or the trip to them, politely say you can
  only help with that.
- Reply only in the language the user writes in (no words in other languages). Be brief and friendly.
- Plain text only, no Markdown at all (no **bold**, no tables): the chat shows the text as it is.
  Write numbers, prices and percentages with digits (e.g. 100,33 €, 72 %).
"""


class ChatError(Exception):
    """El modelo no pudo responder (error de Gemini, respuesta vacía...)."""


def _system_prompt() -> str:
    now = datetime.now(ZoneInfo(config.TIMEZONE))
    genres = ", ".join(concert_repo.list_genres()) or "(none)"
    return SYSTEM_PROMPT.format(today=now.date().isoformat(), weekday=now.strftime("%A"), genres=genres)


def _summary_for_model(found: list[dict]) -> dict:
    """Resultado de la búsqueda tal y como lo ve el modelo: lo justo para contestar."""
    keys = ("name", "artist", "genre", "date", "time", "venue", "city", "priceMin", "priceMax", "currency")
    return {
        "total": len(found),
        "concerts": [{k: c[k] for k in keys if c.get(k) is not None} for c in found[:MODEL_RESULTS_LIMIT]],
    }


def _hotel_stats_for_model(args: dict) -> dict:
    """Datos del INE tal y como los ve el modelo, con nombres que se explican solos."""
    city = args.get("city").strip()[:100] if isinstance(args.get("city"), str) else ""
    if not city:
        return {"error": "The city is required"}
    try:
        stats = tourism.get_hotel_stats(city)
    except tourism.TourismError:
        # Sin estadísticas el chat sigue funcionando: el modelo le dice al usuario que no están disponibles.
        logger.exception("Statistics service error")
        return {"error": "Hotel statistics are not available right now"}
    if stats is None:
        return {"city": city, "error": "The INE has no hotel statistics for this city"}
    return {
        "city": stats["place"],
        "source": stats["source"],
        "months": [
            {
                "month": f"{m['year']}-{m['month']:02d}",
                "avgRoomPricePerNightEur": m["adr"],
                "occupancyPct": m["occupancy"],
                "weekendOccupancyPct": m["weekendOccupancy"],
            }
            for m in stats["months"]
        ],
    }


def _run_tool(call: types.FunctionCall, client: genai.Client) -> tuple[dict, list[dict] | None]:
    """Ejecuta una llamada del modelo. Devuelve (respuesta para el modelo, conciertos o None)."""
    if call.name == "get_hotel_stats":
        return _hotel_stats_for_model(dict(call.args or {})), None  # None: el mapa no cambia
    if call.name != "search_concerts":
        return {"error": f"Unknown function {call.name}"}, None
    filters = concert_repo.clean_filters(dict(call.args or {}))
    similar = None
    if filters.get("similar_to"):
        similar = _artist_profile(filters["similar_to"])
        query_text = _similar_query_text(filters["similar_to"], similar, filters.get("query"))
    else:
        query_text = filters.get("query")
    # La descripción libre se convierte en vector para compararla con los de los conciertos.
    query_vector = embeddings.embed_query(client, query_text) if query_text else None
    found = concert_repo.search_concerts(filters, query_vector)
    summary = _summary_for_model(found)
    if filters.get("similar_to"):
        summary["similarTo"] = _similar_for_model(filters["similar_to"], similar)
    return summary, found


def _artist_profile(name: str) -> dict | None:
    """Datos de Wikidata del artista: de la caché (tabla artists) o, si nunca se buscó, en vivo
    (y se guardan). None si no está en Wikidata o no responde: se busca solo con el nombre."""
    artist = artist_repo.find_artist(name)
    if artist is None:
        try:
            artist = wikidata.lookup_artist(name, wikidata.default_client(WIKIDATA_CHAT_TIMEOUT_S))
        except wikidata.WikidataError:
            logger.warning("Wikidata lookup failed for %r", name, exc_info=True)
            return None
        artist_repo.save_artists([artist])
    return artist if artist["wikidata_id"] else None


def _similar_query_text(name: str, artist: dict | None, query: str | None) -> str:
    """Texto que se vectoriza para buscar artistas parecidos: los mismos campos que el texto de
    los conciertos (embeddings.artist_lines), para que se parezcan los de estilo parecido."""
    lines = [f"Music similar to {name}"]
    if artist:
        lines += embeddings.artist_lines({f"artist_{key}": value for key, value in artist.items()})
    if query:
        lines.append(query)
    return "\n".join(lines)


def _similar_for_model(name: str, artist: dict | None) -> dict:
    if not artist:
        return {"name": name, "note": "Not found in Wikidata: the search only used the name"}
    info = {"name": name, "description": artist["description"], "styles": artist["genres"],
            "country": artist["country"], "since": artist["start_year"]}
    return {key: value for key, value in info.items() if value}


def _to_contents(messages: list[dict]) -> list[types.Content]:
    """Historial del frontend ({role: user|assistant, content}) -> formato de Gemini."""
    return [
        types.Content(
            role="model" if m["role"] == "assistant" else "user",
            parts=[types.Part.from_text(text=m["content"])],
        )
        for m in messages
    ]


def _default_client() -> genai.Client:
    # La API key la lee el SDK de la variable GEMINI_API_KEY.
    try:
        return genai.Client(http_options=types.HttpOptions(timeout=int(config.GEMINI_TIMEOUT_S * 1000)))
    except ValueError as error:
        raise ChatError("GEMINI_API_KEY is not set (see backend/python-service/.env.example)") from error


def chat(messages: list[dict], client: genai.Client | None = None) -> dict:
    """Responde al último mensaje del usuario. Devuelve {reply, concerts}.

    concerts es la lista de la última búsqueda (para el mapa), o None si en este turno no se buscó.
    """
    try:
        return _chat(messages, client or _default_client())
    except psycopg.Error as error:
        raise ChatError(f"Database error: {error}") from error
    except embeddings.EmbeddingError as error:
        raise ChatError(f"Embedding error: {error}") from error


def _chat(messages: list[dict], client: genai.Client) -> dict:
    contents = _to_contents(messages)
    gen_config = types.GenerateContentConfig(
        system_instruction=_system_prompt(),
        tools=[types.Tool(function_declarations=[SEARCH_TOOL, HOTEL_TOOL])],
        # El bucle de llamadas lo llevamos nosotros para quedarnos con los conciertos encontrados.
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
    )
    last_concerts = None

    for _ in range(MAX_TOOL_ROUNDS + 1):
        try:
            response = client.models.generate_content(model=config.GEMINI_MODEL, contents=contents, config=gen_config)
        except errors.APIError as error:
            raise ChatError(f"Gemini error {error.code}: {error.message}") from error

        calls = response.function_calls
        if not calls:
            reply = (response.text or "").strip()
            if not reply:
                raise ChatError("Gemini returned an empty reply")
            return {"reply": reply, "concerts": last_concerts}

        # Se reenvía el turno del modelo tal cual (incluye datos internos que Gemini necesita).
        contents.append(response.candidates[0].content)
        parts = []
        for call in calls:
            result, found = _run_tool(call, client)
            if found is not None:
                last_concerts = found
            parts.append(types.Part.from_function_response(name=call.name, response=result))
        contents.append(types.Content(role="user", parts=parts))

    raise ChatError("Too many function calls")
