"""Búsqueda de conciertos en la BD para el chatbot (solo lectura).

Mismos criterios que el mapa (GET /api/v1/concerts del gateway): próximos conciertos con
coordenadas, y el mismo formato JSON, para que el frontend los pinte igual.
"""

import re
from datetime import date

import psycopg
from psycopg.rows import dict_row

from app.core import config

# Máximo de conciertos que se devuelven al mapa por búsqueda del chatbot.
MAP_LIMIT = 200
# En la búsqueda semántica siempre hay "algo parecido" (se ordena por cercanía, no se descarta):
# solo se devuelven los más cercanos para no llenar el mapa de resultados poco relacionados.
SEMANTIC_LIMIT = 30
# Recomendaciones según los favoritos del usuario (una por artista).
RECOMMEND_LIMIT = 20
TEXT_MAX = 100
QUERY_MAX = 200
DATE_REGEX = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _connect():
    return psycopg.connect(**config.DB, row_factory=dict_row, connect_timeout=5)


def _like_pattern(text: str) -> str:
    """En ILIKE, % y _ son comodines: se escapan para buscar el texto tal cual."""
    return "%" + re.sub(r"[\\%_]", lambda m: "\\" + m.group(0), text) + "%"


def _text(value, max_length: int = TEXT_MAX) -> str:
    return value.strip()[:max_length] if isinstance(value, str) else ""


def vector_literal(values: list[float]) -> str:
    """Formato de texto de pgvector: '[0.1,0.2,...]'. Así no hace falta la librería pgvector."""
    return "[" + ",".join(str(float(v)) for v in values) + "]"


def _date(value) -> str | None:
    """YYYY-MM-DD válido o None (el modelo puede mandar cualquier cosa)."""
    text = _text(value)
    if not DATE_REGEX.match(text):
        return None
    try:
        date.fromisoformat(text)
    except ValueError:
        return None
    return text


def clean_filters(args: dict) -> dict:
    """Normaliza los argumentos que manda el modelo; los vacíos o inválidos se ignoran."""
    filters = {
        "artist": _text(args.get("artist")),
        "city": _text(args.get("city")),
        "genre": _text(args.get("genre")),
        "date_from": _date(args.get("date_from")),
        "date_to": _date(args.get("date_to")),
        "query": _text(args.get("query"), QUERY_MAX),
        "similar_to": _text(args.get("similar_to")),
    }
    return {key: value for key, value in filters.items() if value}


def _public_concert(row: dict) -> dict:
    """Fila de la BD -> JSON público (igual que publicConcert del gateway)."""
    to_number = lambda v: None if v is None else float(v)  # noqa: E731
    return {
        "id": str(row["concert_id"]),
        "name": row["name"],
        "artist": row["artist"],
        "genre": row["genre"],
        "date": row["start_date"],
        "time": row["start_local_time"],
        "venue": row["venue_name"],
        "city": row["city"],
        "latitude": row["latitude"],
        "longitude": row["longitude"],
        "priceMin": to_number(row["price_min"]),
        "priceMax": to_number(row["price_max"]),
        "currency": row["currency"].strip() if row["currency"] else None,
        "url": row["url"],
        "imageUrl": row["image_url"],
    }


def search_concerts(filters: dict, query_vector: list[float] | None = None) -> list[dict]:
    """Próximos conciertos que cumplen los filtros (ya limpios con clean_filters).

    Con query_vector (el embedding de filters["query"]) es búsqueda semántica: los filtros
    se aplican igual y el resultado se ordena por parecido en vez de por fecha.
    """
    conditions = []
    params: list = []

    if artist := filters.get("artist"):
        conditions.append("(c.artist ILIKE %s OR c.name ILIKE %s)")
        params += [_like_pattern(artist)] * 2
    if city := filters.get("city"):
        conditions.append("c.city ILIKE %s")
        params.append(_like_pattern(city))
    if genre := filters.get("genre"):
        conditions.append("(c.genre ILIKE %s OR c.subgenre ILIKE %s)")
        params += [_like_pattern(genre)] * 2
    if date_from := filters.get("date_from"):
        conditions.append("c.start_date >= %s::date")
        params.append(date_from)
    if date_to := filters.get("date_to"):
        conditions.append("c.start_date <= %s::date")
        params.append(date_to)
    if similar_to := filters.get("similar_to"):
        # Se buscan artistas parecidos: sus propios conciertos serían los más cercanos y taparían al resto.
        conditions.append("(c.artist IS NULL OR LOWER(c.artist) <> LOWER(%s))")
        params.append(similar_to)

    if query_vector is None:
        join = ""
        order = "c.start_date, c.start_local_time NULLS LAST"
        limit = MAP_LIMIT
    else:
        # Solo vectores del modelo actual: los de otro modelo no se pueden comparar.
        join = "JOIN concert_embeddings e ON e.concert_id = c.concert_id AND e.model = %s"
        params.insert(0, config.EMBEDDING_MODEL)  # el JOIN va antes que el WHERE en la consulta
        # <=> es la distancia coseno de pgvector: 0 = mismo significado, 2 = opuesto.
        order = "e.embedding <=> %s::vector"
        params.append(vector_literal(query_vector))
        limit = SEMANTIC_LIMIT

    where = "".join(f" AND {c}" for c in conditions)
    params.append(limit)

    with _connect() as conn:
        rows = conn.execute(
            f"""SELECT c.concert_id, c.name, c.artist, c.genre,
                       to_char(c.start_date, 'YYYY-MM-DD') AS start_date,
                       to_char(c.start_local_time, 'HH24:MI') AS start_local_time,
                       c.venue_name, c.city, c.latitude, c.longitude,
                       c.price_min, c.price_max, c.currency, c.url, c.image_url
                FROM concerts c
                {join}
                WHERE c.start_date >= CURRENT_DATE
                  AND c.latitude IS NOT NULL AND c.longitude IS NOT NULL
                  {where}
                ORDER BY {order}
                LIMIT %s""",
            params,
        ).fetchall()
    return [_public_concert(row) for row in rows]


def recommend_concerts(user_id: str) -> dict:
    """Recomendaciones según el gusto del usuario: {basedOn, concerts}.

    El gusto es la media de los embeddings de sus conciertos favoritos (también los ya pasados):
    un punto "en medio" de lo que le gusta. Se recomiendan los próximos conciertos más cercanos a
    ese punto, sin sus favoritos ni conciertos de artistas que ya tiene en favoritos (eso ya lo
    conoce), y uno por artista (si no, un artista con muchas fechas llenaría la lista).
    Cada vector se normaliza antes de la media para que todos los favoritos pesen lo mismo.
    basedOn: favoritos con embedding (0 = no hay con qué recomendar).
    """
    with _connect() as conn:
        rows = conn.execute(
            """WITH favorites AS (
                   SELECT f.concert_id, c.artist, e.embedding
                   FROM user_favorites f
                   JOIN concerts c ON c.concert_id = f.concert_id
                   LEFT JOIN concert_embeddings e ON e.concert_id = f.concert_id AND e.model = %(model)s
                   WHERE f.user_id = %(user_id)s
               ), taste AS (
                   SELECT AVG(l2_normalize(embedding)) AS taste_vector, COUNT(embedding) AS based_on
                   FROM favorites
               ), nearest AS (
                   -- DISTINCT ON se queda con la primera fila de cada artista según el ORDER BY: la más cercana.
                   SELECT DISTINCT ON (LOWER(COALESCE(c.artist, c.name)))
                          c.*, e.embedding <=> taste.taste_vector AS distance
                   FROM concerts c
                   JOIN concert_embeddings e ON e.concert_id = c.concert_id AND e.model = %(model)s
                   CROSS JOIN taste
                   WHERE taste.taste_vector IS NOT NULL
                     AND c.start_date >= CURRENT_DATE
                     AND c.latitude IS NOT NULL AND c.longitude IS NOT NULL
                     AND c.concert_id NOT IN (SELECT concert_id FROM favorites)
                     AND (c.artist IS NULL OR LOWER(c.artist) NOT IN
                          (SELECT LOWER(artist) FROM favorites WHERE artist IS NOT NULL))
                   ORDER BY LOWER(COALESCE(c.artist, c.name)), distance, c.start_date
               )
               SELECT n.concert_id, n.name, n.artist, n.genre,
                      to_char(n.start_date, 'YYYY-MM-DD') AS start_date,
                      to_char(n.start_local_time, 'HH24:MI') AS start_local_time,
                      n.venue_name, n.city, n.latitude, n.longitude,
                      n.price_min, n.price_max, n.currency, n.url, n.image_url,
                      taste.based_on
               FROM taste
               LEFT JOIN nearest n ON TRUE
               ORDER BY n.distance
               LIMIT %(limit)s""",
            {"model": config.EMBEDDING_MODEL, "user_id": user_id, "limit": RECOMMEND_LIMIT},
        ).fetchall()
    # Siempre hay al menos una fila (la de taste): sin recomendaciones, con concert_id NULL.
    based_on = rows[0]["based_on"] if rows else 0
    return {
        "basedOn": based_on,
        "concerts": [_public_concert(row) for row in rows if row["concert_id"] is not None],
    }


def list_genres() -> list[str]:
    """Géneros de los próximos conciertos (se le dan al modelo para que use los nombres exactos)."""
    with _connect() as conn:
        rows = conn.execute(
            """SELECT DISTINCT genre FROM concerts
               WHERE start_date >= CURRENT_DATE AND genre IS NOT NULL
               ORDER BY genre"""
        ).fetchall()
    return [row["genre"] for row in rows]
