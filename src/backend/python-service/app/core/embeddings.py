"""Embeddings de los conciertos para la búsqueda semántica del chatbot.

Cada concierto se convierte en un texto corto (nombre, artista, género y, si se encontró
en Wikidata, la descripción y los estilos del artista) y Gemini lo
convierte en un vector de 768 números. Conciertos parecidos tienen vectores cercanos, así que
luego se podrá buscar "algo tranquilo tipo cantautor" aunque ninguna palabra coincida.

Se ejecuta a mano después de importar conciertos (npm run tm:import):
    npm run ai:embed                                   (desde la raíz)
    docker compose exec ai python -m app.core.embeddings   (en Docker)
Se puede repetir sin coste: solo se vectorizan los conciertos nuevos o cuyo texto ha cambiado.
"""

import hashlib
import logging
import sys
import time

import psycopg
from google import genai
from google.genai import errors, types

from app.core import config
from app.db import embeddings as embedding_repo

logger = logging.getLogger("livexp.embeddings")

# Máximo de textos por petición que admite la API de embeddings de Gemini.
BATCH_SIZE = 100
# En el plan gratuito cada texto cuenta como una petición: 100 por minuto. Al llegar al límite
# (error 429) se espera un minuto y se reintenta.
RATE_LIMIT_WAIT_S = 60
RATE_LIMIT_RETRIES = 3


class EmbeddingError(Exception):
    """No se pudieron generar los embeddings (error de Gemini, respuesta incompleta...)."""


class RateLimitError(EmbeddingError):
    """Gemini rechaza la petición por superar la cuota (429): se puede reintentar más tarde."""


def concert_text(concert: dict) -> str:
    """Texto que se vectoriza. Solo lo que describe *qué música* es: la fecha, el precio y el lugar
    no aportan significado musical y ya se filtran con SQL. El lugar además sesgaba las
    recomendaciones (salían conciertos de la misma ciudad que los favoritos, no del mismo estilo)."""
    lines = [concert["name"]]
    if concert["artist"] and concert["artist"] != concert["name"]:
        lines.append(f"Artist: {concert['artist']}")
    genres = [g for g in (concert["genre"], concert["subgenre"]) if g]
    if genres:
        lines.append("Genre: " + ", ".join(dict.fromkeys(genres)))  # sin repetir si son iguales
    lines += artist_lines(concert)
    return "\n".join(lines)


def artist_lines(artist: dict) -> list[str]:
    """Lo que dice Wikidata del artista (tabla artists; ver app/core/wikidata.py). Es lo que
    distingue de verdad un estilo de otro: Ticketmaster solo da un género general."""
    lines = []
    if artist.get("artist_description"):
        lines.append(f"About the artist: {artist['artist_description']}")
    if artist.get("artist_genres"):
        lines.append("Artist styles: " + ", ".join(artist["artist_genres"]))
    origin = [artist.get("artist_country"), artist.get("artist_start_year") and f"since {artist['artist_start_year']}"]
    if any(origin):
        lines.append("Artist origin: " + ", ".join(str(o) for o in origin if o))
    return lines


def content_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def embed_documents(client: genai.Client, texts: list[str]) -> list[list[float]]:
    """Vectores de los conciertos (como máximo BATCH_SIZE textos), en el mismo orden.
    RETRIEVAL_DOCUMENT: optimiza el vector para ser *encontrado* por una pregunta."""
    return _embed(client, texts, "RETRIEVAL_DOCUMENT")


def embed_query(client: genai.Client, text: str) -> list[float]:
    """Vector de lo que busca el usuario. RETRIEVAL_QUERY: el par de RETRIEVAL_DOCUMENT."""
    return _embed(client, [text], "RETRIEVAL_QUERY")[0]


def _embed(client: genai.Client, texts: list[str], task_type: str) -> list[list[float]]:
    try:
        response = client.models.embed_content(
            model=config.EMBEDDING_MODEL,
            contents=texts,
            config=types.EmbedContentConfig(task_type=task_type, output_dimensionality=config.EMBEDDING_DIM),
        )
    except errors.APIError as error:
        error_type = RateLimitError if error.code == 429 else EmbeddingError
        raise error_type(f"Gemini error {error.code}: {error.message}") from error

    vectors = [e.values for e in response.embeddings or []]
    if len(vectors) != len(texts) or any(not v or len(v) != config.EMBEDDING_DIM for v in vectors):
        raise EmbeddingError(f"Gemini returned {len(vectors)} embeddings for {len(texts)} texts or a wrong dimension")
    return vectors


def _embed_waiting_for_quota(client: genai.Client, texts: list[str], sleep) -> list[list[float]]:
    for attempt in range(RATE_LIMIT_RETRIES + 1):
        try:
            return embed_documents(client, texts)
        except RateLimitError:
            if attempt == RATE_LIMIT_RETRIES:
                raise
            logger.info("Gemini quota reached, waiting %d s...", RATE_LIMIT_WAIT_S)
            sleep(RATE_LIMIT_WAIT_S)


def sync_embeddings(client: genai.Client | None = None, sleep=time.sleep) -> dict:
    """Genera los embeddings que faltan o están desactualizados. Devuelve {total, updated}.

    Se guarda lote a lote: si falla a mitad (p. ej. se agota la cuota diaria), lo ya guardado se
    conserva y al volver a ejecutarlo continúa por donde iba. `sleep` se sustituye en los tests.
    """
    concerts = embedding_repo.upcoming_concerts()
    pending = []
    for concert in concerts:
        text = concert_text(concert)
        digest = content_hash(text)
        # Se regenera si el texto ha cambiado o si se generó con otro modelo (vectores incompatibles).
        if concert["content_hash"] != digest or concert["model"] != config.EMBEDDING_MODEL:
            pending.append((concert["concert_id"], text, digest))

    if pending:
        client = client or _default_client()
    for start in range(0, len(pending), BATCH_SIZE):
        batch = pending[start:start + BATCH_SIZE]
        vectors = _embed_waiting_for_quota(client, [text for _, text, _ in batch], sleep)
        embedding_repo.save_embeddings(
            [(concert_id, vector, digest) for (concert_id, _, digest), vector in zip(batch, vectors)],
            config.EMBEDDING_MODEL,
        )
        logger.info("Embedded %d/%d concerts", start + len(batch), len(pending))

    return {"total": len(concerts), "updated": len(pending)}


def _default_client() -> genai.Client:
    try:
        return genai.Client(http_options=types.HttpOptions(timeout=int(config.GEMINI_TIMEOUT_S * 1000)))
    except ValueError as error:
        raise EmbeddingError("GEMINI_API_KEY is not set (see backend/python-service/.env.example)") from error


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    # Sin una línea por cada petición HTTP (el SDK de Gemini usa "httpx2"; versiones antiguas, "httpx").
    for name in ("httpx", "httpx2"):
        logging.getLogger(name).setLevel(logging.WARNING)
    try:
        stats = sync_embeddings()
    except (EmbeddingError, psycopg.Error) as error:
        logger.error("ERROR: %s", error)
        return 1
    logger.info("Done: %d upcoming concerts, %d embeddings created or updated (model %s)",
                stats["total"], stats["updated"], config.EMBEDDING_MODEL)
    return 0


if __name__ == "__main__":
    sys.exit(main())
