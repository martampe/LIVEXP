"""Lectura y escritura de la tabla artists (datos de Wikidata de cada artista)."""

from app.db.concerts import _connect


def artists_to_check(refresh_days: int) -> list[str]:
    """Artistas de los próximos conciertos que nunca se han buscado en Wikidata o que se
    buscaron hace más de refresh_days días."""
    with _connect() as conn:
        rows = conn.execute(
            """SELECT DISTINCT c.artist
               FROM concerts c
               LEFT JOIN artists a ON a.name = c.artist
               WHERE c.start_date >= CURRENT_DATE
                 AND c.latitude IS NOT NULL AND c.longitude IS NOT NULL
                 AND c.artist IS NOT NULL
                 AND (a.name IS NULL OR a.checked_at < NOW() - make_interval(days => %s))
               ORDER BY c.artist""",
            [refresh_days],
        ).fetchall()
    return [row["artist"] for row in rows]


def save_artists(artists: list[dict]) -> None:
    """Guarda los artistas consultados (los no encontrados, con wikidata_id None) en una transacción."""
    with _connect() as conn:
        conn.cursor().executemany(
            """INSERT INTO artists (name, wikidata_id, description, genres, country, start_year, checked_at)
               VALUES (%(name)s, %(wikidata_id)s, %(description)s, %(genres)s, %(country)s, %(start_year)s, NOW())
               ON CONFLICT (name) DO UPDATE
               SET wikidata_id = EXCLUDED.wikidata_id,
                   description = EXCLUDED.description,
                   genres = EXCLUDED.genres,
                   country = EXCLUDED.country,
                   start_year = EXCLUDED.start_year,
                   checked_at = NOW()""",
            artists,
        )


def find_artist(name: str) -> dict | None:
    """Artista ya consultado (sin distinguir mayúsculas), encontrado o no; None si nunca se buscó."""
    with _connect() as conn:
        return conn.execute(
            """SELECT name, wikidata_id, description, genres, country, start_year
               FROM artists WHERE LOWER(name) = LOWER(%s)
               ORDER BY wikidata_id IS NULL  -- si hay varios, primero uno encontrado
               LIMIT 1""",
            [name],
        ).fetchone()
