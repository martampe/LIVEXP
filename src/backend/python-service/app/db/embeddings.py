"""Lectura y escritura de la tabla concert_embeddings (búsqueda semántica)."""

from app.db.concerts import _connect, vector_literal


def upcoming_concerts() -> list[dict]:
    """Conciertos que puede devolver el chatbot (mismos criterios que search_concerts),
    con el hash y el modelo de su embedding actual (None si todavía no tiene) y los datos de
    Wikidata del artista (None si no se encontró)."""
    with _connect() as conn:
        return conn.execute(
            """SELECT c.concert_id, c.name, c.artist, c.genre, c.subgenre,
                      a.description AS artist_description, a.genres AS artist_genres,
                      a.country AS artist_country, a.start_year AS artist_start_year,
                      e.content_hash, e.model
               FROM concerts c
               LEFT JOIN artists a ON a.name = c.artist AND a.wikidata_id IS NOT NULL
               LEFT JOIN concert_embeddings e ON e.concert_id = c.concert_id
               WHERE c.start_date >= CURRENT_DATE
                 AND c.latitude IS NOT NULL AND c.longitude IS NOT NULL
               ORDER BY c.start_date"""
        ).fetchall()


def save_embeddings(rows: list[tuple], model: str) -> None:
    """Guarda (concert_id, vector, content_hash) en una transacción; si ya existía, lo sustituye."""
    with _connect() as conn:
        conn.cursor().executemany(
            """INSERT INTO concert_embeddings (concert_id, embedding, content_hash, model, updated_at)
               VALUES (%s, %s::vector, %s, %s, NOW())
               ON CONFLICT (concert_id) DO UPDATE
               SET embedding = EXCLUDED.embedding,
                   content_hash = EXCLUDED.content_hash,
                   model = EXCLUDED.model,
                   updated_at = NOW()""",
            [(concert_id, vector_literal(vector), content_hash, model) for concert_id, vector, content_hash in rows],
        )
