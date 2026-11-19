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
TEXT_MAX = 100
DATE_REGEX = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _connect():
    return psycopg.connect(**config.DB, row_factory=dict_row, connect_timeout=5)


def _like_pattern(text: str) -> str:
    """En ILIKE, % y _ son comodines: se escapan para buscar el texto tal cual."""
    return "%" + re.sub(r"[\\%_]", lambda m: "\\" + m.group(0), text) + "%"


def _text(value) -> str:
    return value.strip()[:TEXT_MAX] if isinstance(value, str) else ""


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


def search_concerts(filters: dict) -> list[dict]:
    """Próximos conciertos que cumplen los filtros (ya limpios con clean_filters)."""
    conditions = []
    params: list = []

    if artist := filters.get("artist"):
        conditions.append("(artist ILIKE %s OR name ILIKE %s)")
        params += [_like_pattern(artist)] * 2
    if city := filters.get("city"):
        conditions.append("city ILIKE %s")
        params.append(_like_pattern(city))
    if genre := filters.get("genre"):
        conditions.append("(genre ILIKE %s OR subgenre ILIKE %s)")
        params += [_like_pattern(genre)] * 2
    if date_from := filters.get("date_from"):
        conditions.append("start_date >= %s::date")
        params.append(date_from)
    if date_to := filters.get("date_to"):
        conditions.append("start_date <= %s::date")
        params.append(date_to)

    where = "".join(f" AND {c}" for c in conditions)
    params.append(MAP_LIMIT)

    with _connect() as conn:
        rows = conn.execute(
            f"""SELECT concert_id, name, artist, genre,
                       to_char(start_date, 'YYYY-MM-DD') AS start_date,
                       to_char(start_local_time, 'HH24:MI') AS start_local_time,
                       venue_name, city, latitude, longitude,
                       price_min, price_max, currency, url, image_url
                FROM concerts
                WHERE start_date >= CURRENT_DATE
                  AND latitude IS NOT NULL AND longitude IS NOT NULL
                  {where}
                ORDER BY start_date, start_local_time NULLS LAST
                LIMIT %s""",
            params,
        ).fetchall()
    return [_public_concert(row) for row in rows]


def list_genres() -> list[str]:
    """Géneros de los próximos conciertos (se le dan al modelo para que use los nombres exactos)."""
    with _connect() as conn:
        rows = conn.execute(
            """SELECT DISTINCT genre FROM concerts
               WHERE start_date >= CURRENT_DATE AND genre IS NOT NULL
               ORDER BY genre"""
        ).fetchall()
    return [row["genre"] for row in rows]
