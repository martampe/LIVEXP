"""Tests del chatbot sin llamar a Gemini ni a la BD (se sustituyen por versiones falsas)."""

import httpx2
import pytest
from fastapi.testclient import TestClient
from google.genai import errors, types

import main
from app.core import chatbot, config, tourism, wikidata
from app.db import artists as artist_repo
from app.db import concerts as concert_repo

CONCERT = {
    "id": "c-1", "name": "Rock Night", "artist": "The Band", "genre": "Rock", "date": "2026-12-05",
    "time": "21:00", "venue": "BEC", "city": "Bilbao", "latitude": 43.2, "longitude": -2.9,
    "priceMin": 30.0, "priceMax": None, "currency": "EUR", "url": None, "imageUrl": None,
}


def text_response(text):
    return types.GenerateContentResponse(
        candidates=[types.Candidate(content=types.Content(role="model", parts=[types.Part(text=text)]))]
    )


def call_response(name, args):
    part = types.Part(function_call=types.FunctionCall(name=name, args=args))
    return types.GenerateContentResponse(candidates=[types.Candidate(content=types.Content(role="model", parts=[part]))])


class FakeGemini:
    """Devuelve las respuestas preparadas en orden y guarda lo que se le envía."""

    def __init__(self, *responses):
        self.responses = list(responses)
        self.requests = []
        self.models = self

    def generate_content(self, *, model, contents, config):
        self.requests.append({"model": model, "contents": list(contents), "config": config})
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response

    def embed_content(self, *, model, contents, config):
        self.requests.append({"model": model, "contents": list(contents), "config": config})
        return types.EmbedContentResponse(
            embeddings=[types.ContentEmbedding(values=[0.1] * config.output_dimensionality) for _ in contents]
        )


@pytest.fixture
def searches(monkeypatch):
    """Sustituye la BD: guarda los filtros de cada búsqueda y devuelve CONCERT.
    El vector de la búsqueda semántica queda en searches.vectors."""
    class Searches(list):
        pass

    calls = Searches()
    calls.vectors = []
    monkeypatch.setattr(concert_repo, "list_genres", lambda: ["Pop", "Rock"])

    def fake_search(filters, query_vector=None):
        calls.append(filters)
        calls.vectors.append(query_vector)
        return [CONCERT]

    monkeypatch.setattr(concert_repo, "search_concerts", fake_search)
    return calls


USER_ASKS = [{"role": "user", "content": "Rock concerts in Bilbao?"}]


def test_reply_without_search(searches):
    gemini = FakeGemini(text_response("Hi! Ask me about concerts."))
    result = chatbot.chat([{"role": "user", "content": "hola"}], client=gemini)
    assert result == {"reply": "Hi! Ask me about concerts.", "concerts": None}
    assert searches == []


def test_search_then_reply(searches):
    gemini = FakeGemini(
        call_response("search_concerts", {"city": " Bilbao ", "genre": "Rock", "date_from": "not-a-date"}),
        text_response("I found 1 rock concert in Bilbao."),
    )
    result = chatbot.chat(USER_ASKS, client=gemini)

    assert result == {"reply": "I found 1 rock concert in Bilbao.", "concerts": [CONCERT]}
    # Filtros limpios: sin espacios y sin la fecha inválida.
    assert searches == [{"city": "Bilbao", "genre": "Rock"}]

    # En la segunda llamada Gemini recibe su propio turno y el resultado de la función.
    second = gemini.requests[1]["contents"]
    assert second[-2].role == "model"
    response_part = second[-1].parts[0].function_response
    assert response_part.name == "search_concerts"
    assert response_part.response["total"] == 1
    assert response_part.response["concerts"][0]["artist"] == "The Band"
    assert "latitude" not in response_part.response["concerts"][0]  # el modelo no necesita coordenadas


def test_semantic_search_embeds_the_query(searches):
    gemini = FakeGemini(
        call_response("search_concerts", {"city": "Bilbao", "query": " calm acoustic singer-songwriter "}),
        text_response("Here are some suggestions."),
    )
    result = chatbot.chat(USER_ASKS, client=gemini)

    assert result["concerts"] == [CONCERT]
    assert searches == [{"city": "Bilbao", "query": "calm acoustic singer-songwriter"}]
    embed_request = gemini.requests[1]  # entre las dos llamadas a generate_content
    assert embed_request["contents"] == ["calm acoustic singer-songwriter"]
    assert embed_request["config"].task_type == "RETRIEVAL_QUERY"
    assert len(searches.vectors[0]) == config.EMBEDDING_DIM


ARCTIC_MONKEYS = {
    "name": "Arctic Monkeys", "wikidata_id": "Q19370", "description": "English rock band",
    "genres": ["indie rock", "garage rock"], "country": "United Kingdom", "start_year": 2002,
}


@pytest.fixture
def artists(monkeypatch):
    """Sustituye la tabla artists y Wikidata. artists.cache: lo guardado; artists.lookups: consultas a Wikidata."""
    class Artists:
        cache = {}
        lookups = []
        saved = []
        wikidata_result = None  # lo que devuelve Wikidata (o una excepción)

    def lookup(name, client):
        Artists.lookups.append(name)
        if isinstance(Artists.wikidata_result, Exception):
            raise Artists.wikidata_result
        return Artists.wikidata_result

    monkeypatch.setattr(artist_repo, "find_artist", lambda name: Artists.cache.get(name.lower()))
    monkeypatch.setattr(artist_repo, "save_artists", lambda rows: Artists.saved.extend(rows))
    monkeypatch.setattr(wikidata, "lookup_artist", lookup)
    monkeypatch.setattr(wikidata, "default_client", lambda timeout_s=None: None)
    Artists.cache, Artists.lookups, Artists.saved = {}, [], []
    return Artists


def test_similar_artist_search_uses_wikidata_styles(searches, artists):
    artists.cache["arctic monkeys"] = ARCTIC_MONKEYS
    gemini = FakeGemini(
        call_response("search_concerts", {"similar_to": "Arctic Monkeys", "city": "Madrid"}),
        text_response("Some indie rock bands you may like."),
    )
    chatbot.chat(USER_ASKS, client=gemini)

    assert searches == [{"city": "Madrid", "similar_to": "Arctic Monkeys"}]
    assert gemini.requests[1]["contents"] == [
        "Music similar to Arctic Monkeys\nAbout the artist: English rock band\n"
        "Artist styles: indie rock, garage rock\nArtist origin: United Kingdom, since 2002"
    ]
    assert artists.lookups == []  # estaba en la caché: no se consulta Wikidata
    response_part = gemini.requests[2]["contents"][-1].parts[0].function_response
    assert response_part.response["similarTo"]["styles"] == ["indie rock", "garage rock"]


def test_similar_artist_not_in_cache_is_looked_up_and_saved(searches, artists):
    artists.wikidata_result = ARCTIC_MONKEYS
    gemini = FakeGemini(call_response("search_concerts", {"similar_to": "Arctic Monkeys"}), text_response("ok"))
    chatbot.chat(USER_ASKS, client=gemini)

    assert artists.lookups == ["Arctic Monkeys"]
    assert artists.saved == [ARCTIC_MONKEYS]
    assert "indie rock" in gemini.requests[1]["contents"][0]


@pytest.mark.parametrize("wikidata_result", [
    {**ARCTIC_MONKEYS, "wikidata_id": None, "description": None, "genres": []},  # no está en Wikidata
    wikidata.WikidataError("Wikidata error 503"),                             # Wikidata no responde
])
def test_similar_artist_without_wikidata_uses_only_the_name(searches, artists, wikidata_result):
    artists.wikidata_result = wikidata_result
    gemini = FakeGemini(
        call_response("search_concerts", {"similar_to": "Arctic Monkeys", "query": "loud guitars"}),
        text_response("ok"),
    )
    result = chatbot.chat(USER_ASKS, client=gemini)

    assert result["concerts"] == [CONCERT]  # el chat sigue funcionando
    assert gemini.requests[1]["contents"] == ["Music similar to Arctic Monkeys\nloud guitars"]
    response_part = gemini.requests[2]["contents"][-1].parts[0].function_response
    assert "Not found in Wikidata" in response_part.response["similarTo"]["note"]


def test_exact_search_does_not_embed(searches):
    gemini = FakeGemini(call_response("search_concerts", {"city": "Bilbao"}), text_response("ok"))
    chatbot.chat(USER_ASKS, client=gemini)
    assert searches.vectors == [None]
    assert len(gemini.requests) == 2  # solo las dos llamadas al chat, ningún embedding


def test_system_prompt_includes_genres_and_today(searches):
    gemini = FakeGemini(text_response("ok"))
    chatbot.chat(USER_ASKS, client=gemini)
    prompt = gemini.requests[0]["config"].system_instruction
    assert "Pop, Rock" in prompt
    assert "Today is 20" in prompt


def test_history_roles_are_mapped(searches):
    gemini = FakeGemini(text_response("ok"))
    history = [
        {"role": "user", "content": "hola"},
        {"role": "assistant", "content": "¡Hola!"},
        {"role": "user", "content": "rock"},
    ]
    chatbot.chat(history, client=gemini)
    assert [c.role for c in gemini.requests[0]["contents"]] == ["user", "model", "user"]


def test_too_many_function_calls(searches):
    rounds = chatbot.MAX_TOOL_ROUNDS + 1
    gemini = FakeGemini(*[call_response("search_concerts", {}) for _ in range(rounds)])
    with pytest.raises(chatbot.ChatError):
        chatbot.chat(USER_ASKS, client=gemini)


def test_unknown_function_is_reported_to_the_model(searches):
    gemini = FakeGemini(call_response("delete_everything", {}), text_response("Sorry."))
    result = chatbot.chat(USER_ASKS, client=gemini)
    assert result["concerts"] is None
    assert searches == []
    assert "error" in gemini.requests[1]["contents"][-1].parts[0].function_response.response


def test_gemini_error_becomes_chat_error(searches):
    gemini = FakeGemini(errors.ServerError(503, {"error": {"code": 503, "message": "overloaded"}}))
    with pytest.raises(chatbot.ChatError):
        chatbot.chat(USER_ASKS, client=gemini)


def test_empty_reply_is_an_error(searches):
    with pytest.raises(chatbot.ChatError):
        chatbot.chat(USER_ASKS, client=FakeGemini(text_response("   ")))


# ---- Filtros ----

def test_clean_filters():
    assert concert_repo.clean_filters({
        "artist": "  Rosalía ",
        "city": "",
        "genre": None,
        "date_from": "2026-02-30",  # no existe
        "date_to": "2026-12-31",
        "other": "x",
    }) == {"artist": "Rosalía", "date_to": "2026-12-31"}
    assert concert_repo.clean_filters({"artist": 123, "city": "a" * 500}) == {"city": "a" * 100}


def test_like_pattern_escapes_wildcards():
    assert concert_repo._like_pattern("100%_rock") == r"%100\%\_rock%"


# ---- API ----

@pytest.fixture
def api():
    return TestClient(main.app)


def test_api_chat(api, monkeypatch):
    monkeypatch.setattr(chatbot, "chat", lambda messages: {"reply": "hi", "concerts": [CONCERT]})
    res = api.post("/chat", json={"messages": USER_ASKS})
    assert res.status_code == 200
    assert res.json() == {"reply": "hi", "concerts": [CONCERT]}


@pytest.mark.parametrize("body", [
    {},
    {"messages": []},
    {"messages": [{"role": "assistant", "content": "hi"}]},  # el último debe ser del usuario
    {"messages": [{"role": "system", "content": "hi"}]},
    {"messages": [{"role": "user", "content": ""}]},
    {"messages": [{"role": "user", "content": "x" * 4001}]},
    {"messages": USER_ASKS * 21},
])
def test_api_chat_validation(api, body):
    assert api.post("/chat", json=body).status_code == 422


def test_api_chat_error(api, monkeypatch):
    def fail(messages):
        raise chatbot.ChatError("boom")

    monkeypatch.setattr(chatbot, "chat", fail)
    res = api.post("/chat", json={"messages": USER_ASKS})
    assert res.status_code == 502
    assert res.json()["detail"]


def test_database_error_becomes_chat_error(monkeypatch):
    import psycopg

    def broken():
        raise psycopg.OperationalError("connection refused")

    monkeypatch.setattr(concert_repo, "list_genres", broken)
    with pytest.raises(chatbot.ChatError):
        chatbot.chat(USER_ASKS, client=FakeGemini(text_response("ok")))


def test_missing_api_key_becomes_chat_error(searches, monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    with pytest.raises(chatbot.ChatError, match="GEMINI_API_KEY"):
        chatbot.chat(USER_ASKS)


# ---- Estadísticas hoteleras (INE) ----

BILBAO_STATS = {
    "city": "Bilbao", "place": "Bilbao", "source": "INE",
    "months": [
        {"year": 2026, "month": 3, "adr": 100.33, "occupancy": 56.26, "weekendOccupancy": 67.04},
        {"year": 2026, "month": 9, "adr": 148.01, "occupancy": 76.38, "weekendOccupancy": None},
    ],
}


def test_hotel_stats_tool(searches, monkeypatch):
    asked = []
    monkeypatch.setattr(tourism, "get_hotel_stats", lambda city: asked.append(city) or BILBAO_STATS)
    gemini = FakeGemini(
        call_response("get_hotel_stats", {"city": " Bilbao "}),
        text_response("In March 2026 a hotel room in Bilbao cost 100 € per night on average (INE)."),
    )
    result = chatbot.chat([{"role": "user", "content": "¿Cuánto cuesta dormir en Bilbao en marzo?"}], client=gemini)

    assert asked == ["Bilbao"]
    assert result["concerts"] is None  # el mapa no cambia
    assert searches == []
    response = gemini.requests[1]["contents"][-1].parts[0].function_response.response
    assert response["city"] == "Bilbao"
    assert response["months"][0] == {
        "month": "2026-03", "avgRoomPricePerNightEur": 100.33, "occupancyPct": 56.26, "weekendOccupancyPct": 67.04,
    }


def test_hotel_tool_is_offered_to_the_model(searches):
    gemini = FakeGemini(text_response("ok"))
    chatbot.chat(USER_ASKS, client=gemini)
    names = [f.name for f in gemini.requests[0]["config"].tools[0].function_declarations]
    assert names == ["search_concerts", "get_hotel_stats"]


@pytest.mark.parametrize("stats, expected_error", [
    (None, "no hotel statistics"),                             # el INE no tiene la ciudad
    (tourism.TourismError("down"), "not available right now"),  # el servicio no responde
])
def test_hotel_stats_errors_are_told_to_the_model(searches, monkeypatch, stats, expected_error):
    def fake(city):
        if isinstance(stats, Exception):
            raise stats
        return stats

    monkeypatch.setattr(tourism, "get_hotel_stats", fake)
    gemini = FakeGemini(call_response("get_hotel_stats", {"city": "Benalup"}), text_response("Sorry, no data."))
    result = chatbot.chat(USER_ASKS, client=gemini)  # el chat no falla
    assert result["reply"] == "Sorry, no data."
    assert expected_error in gemini.requests[1]["contents"][-1].parts[0].function_response.response["error"]


def test_hotel_stats_without_city(searches, monkeypatch):
    monkeypatch.setattr(tourism, "get_hotel_stats", lambda city: pytest.fail("should not be called"))
    gemini = FakeGemini(call_response("get_hotel_stats", {}), text_response("Which city?"))
    chatbot.chat(USER_ASKS, client=gemini)
    assert "error" in gemini.requests[1]["contents"][-1].parts[0].function_response.response


# ---- Cliente del servicio de estadísticas ----

def stats_client(status, body=None):
    def handler(request):
        assert request.url.path == "/tourism"
        assert request.url.params["city"] == "Pamplona/Iruña"
        return httpx2.Response(status, json=body or {})

    return httpx2.Client(transport=httpx2.MockTransport(handler))


def test_tourism_client():
    assert tourism.get_hotel_stats("Pamplona/Iruña", stats_client(200, BILBAO_STATS)) == BILBAO_STATS
    assert tourism.get_hotel_stats("Pamplona/Iruña", stats_client(404)) is None
    with pytest.raises(tourism.TourismError):
        tourism.get_hotel_stats("Pamplona/Iruña", stats_client(503))


def test_tourism_client_service_down():
    def refuse(request):
        raise httpx2.ConnectError("connection refused")

    with pytest.raises(tourism.TourismError):
        tourism.get_hotel_stats("Bilbao", httpx2.Client(transport=httpx2.MockTransport(refuse)))
