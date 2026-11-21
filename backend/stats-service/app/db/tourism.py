"""Caché de estadísticas hoteleras del INE (tabla tourism_stats)."""

import psycopg
from psycopg.rows import dict_row

from app.core import config


def _connect():
    return psycopg.connect(**config.DB, row_factory=dict_row, connect_timeout=5)


def list_places() -> list[str]:
    with _connect() as conn:
        rows = conn.execute("SELECT DISTINCT place FROM tourism_stats ORDER BY place").fetchall()
    return [row["place"] for row in rows]


def last_months(place: str, count: int = 12) -> list[dict]:
    """Los últimos `count` meses publicados del lugar, del más antiguo al más reciente."""
    with _connect() as conn:
        rows = conn.execute(
            """SELECT year, month, adr, occupancy, weekend_occupancy
               FROM tourism_stats
               WHERE place = %s
               ORDER BY year DESC, month DESC
               LIMIT %s""",
            [place, count],
        ).fetchall()
    return list(reversed(rows))


def save_stats(rows: list[dict]) -> None:
    """Guarda las filas {place, year, month, adr, occupancy, weekend_occupancy} en una transacción.
    Si el mes ya estaba, se sustituye (el INE a veces corrige los datos provisionales)."""
    with _connect() as conn:
        conn.cursor().executemany(
            """INSERT INTO tourism_stats (place, year, month, adr, occupancy, weekend_occupancy, updated_at)
               VALUES (%(place)s, %(year)s, %(month)s, %(adr)s, %(occupancy)s, %(weekend_occupancy)s, NOW())
               ON CONFLICT (place, year, month) DO UPDATE
               SET adr = EXCLUDED.adr,
                   occupancy = EXCLUDED.occupancy,
                   weekend_occupancy = EXCLUDED.weekend_occupancy,
                   updated_at = NOW()""",
            rows,
        )
