"""Datos de los artistas desde Wikidata (Web of Data) para la búsqueda semántica.

Ticketmaster solo da un género muy general ("Rock", "Pop"): con eso, dos grupos muy distintos
tienen casi el mismo embedding. De Wikidata se sacan, para cada artista, su descripción
("English rock band"), sus estilos ("indie rock", "garage rock"), su país y el año en que empezó.
Se añaden al texto que se vectoriza (app/core/embeddings.py) y sirven al chatbot para buscar
artistas parecidos a uno que le guste al usuario.

Para cada artista:
  1. Se busca su nombre en Wikidata (API wbsearchentities) y se quedan los resultados cuyo
     nombre o alias coincide exactamente (sin mayúsculas ni tildes).
  2. Con una consulta SPARQL se piden los datos de esos candidatos y solo se aceptan los que
     tienen identificador de artista en MusicBrainz (P434) o Spotify (P1902): así "Queen" es el
     grupo y no una reina. Se queda el primero (Wikidata los ordena por relevancia).

Se ejecuta a mano después de importar conciertos y antes de generar los embeddings:
    npm run ai:artists                                    (desde la raíz)
    docker compose exec ai python -m app.core.wikidata    (en Docker)
Se puede repetir: solo consulta los artistas nuevos o revisados hace más de REFRESH_DAYS días.
"""

import logging
import re
import sys
import time
import unicodedata

import httpx2
import psycopg

from app.core import config
from app.db import artists as artist_repo

logger = logging.getLogger("livexp.wikidata")

SEARCH_URL = "https://www.wikidata.org/w/api.php"
SPARQL_URL = "https://query.wikidata.org/sparql"

REFRESH_DAYS = 30
# Artistas por consulta SPARQL y pausa entre lotes (Wikidata pide no saturar su servicio).
BATCH_SIZE = 25
BATCH_PAUSE_S = 1
SEARCH_RESULTS = 7
MAX_GENRES = 5
QID_REGEX = re.compile(r"^Q\d+$")

# Propiedades de Wikidata que se usan:
#   P434 MusicBrainz artist ID · P1902 Spotify artist ID   -> es un artista musical
#   P136 género · P495 país de origen (grupos) · P27 nacionalidad (personas)
#   P571 fecha de fundación (grupos) · P2031 inicio del periodo de actividad (personas)
SPARQL_QUERY = """
SELECT ?item ?itemDescription ?genreLabel ?countryLabel ?start WHERE {{
  VALUES ?item {{ {items} }}
  FILTER EXISTS {{ {{ ?item wdt:P434 [] }} UNION {{ ?item wdt:P1902 [] }} }}
  OPTIONAL {{ ?item wdt:P136 ?genre }}
  OPTIONAL {{ ?item wdt:P495|wdt:P27 ?country }}
  OPTIONAL {{ ?item wdt:P571|wdt:P2031 ?start }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en,es". }}
}}
"""


class WikidataError(Exception):
    """Wikidata no responde, rechaza la petición o falta configuración."""


def default_client(timeout_s: float | None = None) -> httpx2.Client:
    if not config.WIKIDATA_USER_AGENT:
        raise WikidataError(
            "WIKIDATA_USER_AGENT is not set: Wikidata requires a User-Agent with a contact "
            "(see backend/python-service/.env.example)"
        )
    return httpx2.Client(
        timeout=timeout_s or config.WIKIDATA_TIMEOUT_S,
        headers={"User-Agent": config.WIKIDATA_USER_AGENT},
    )


def normalize(text: str) -> str:
    """Para comparar nombres: sin tildes, sin mayúsculas y con los espacios normalizados."""
    decomposed = unicodedata.normalize("NFKD", text)
    without_accents = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(without_accents.casefold().split())


def _get_json(client: httpx2.Client, method: str, url: str, **kwargs) -> dict:
    try:
        response = client.request(method, url, **kwargs)
    except httpx2.HTTPError as error:
        raise WikidataError(f"Wikidata unavailable: {error}") from error
    if response.status_code != 200:
        raise WikidataError(f"Wikidata error {response.status_code}: {response.text[:200]}")
    try:
        return response.json()
    except ValueError as error:
        raise WikidataError("Wikidata returned invalid JSON") from error


def search_candidates(client: httpx2.Client, name: str) -> list[str]:
    """Ids de Wikidata (Q...) cuyo nombre o alias es exactamente `name`, por orden de relevancia."""
    data = _get_json(client, "GET", SEARCH_URL, params={
        "action": "wbsearchentities", "search": name, "language": "es", "uselang": "es",
        "type": "item", "limit": SEARCH_RESULTS, "format": "json",
    })
    wanted = normalize(name)
    ids = []
    for result in data.get("search", []):
        matched = result.get("match", {}).get("text") or result.get("label") or ""
        if normalize(matched) == wanted and result.get("id") not in ids:
            ids.append(result["id"])
    return ids


def _year(value: str | None) -> int | None:
    """'2002-01-01T00:00:00Z' -> 2002 (las fechas antes de Cristo no interesan)."""
    if not value or not value[:4].isdigit():
        return None
    return int(value[:4])


def _label(value: str | None) -> str | None:
    """Sin etiqueta en inglés ni en español, el servicio de SPARQL devuelve el id (Q123): se descarta."""
    return value if value and not QID_REGEX.match(value) else None


def music_artists(client: httpx2.Client, ids: list[str]) -> dict[str, dict]:
    """Datos de los ids que son artistas musicales: {id: {description, genres, country, start_year}}."""
    if not ids:
        return {}
    query = SPARQL_QUERY.format(items=" ".join(f"wd:{i}" for i in ids if QID_REGEX.match(i)))
    data = _get_json(client, "POST", SPARQL_URL, data={"query": query},
                     headers={"Accept": "application/sparql-results+json"})

    # Una fila por cada combinación de género, país y fecha: se agrupan por artista.
    found: dict[str, dict] = {}
    for row in data.get("results", {}).get("bindings", []):
        value = lambda key: row.get(key, {}).get("value")  # noqa: E731
        qid = value("item").rsplit("/", 1)[-1]
        artist = found.setdefault(qid, {"description": None, "genres": [], "country": None, "start_year": None})
        artist["description"] = artist["description"] or value("itemDescription")
        genre = _label(value("genreLabel"))
        if genre and genre not in artist["genres"] and len(artist["genres"]) < MAX_GENRES:
            artist["genres"].append(genre)
        artist["country"] = artist["country"] or _label(value("countryLabel"))
        year = _year(value("start"))
        if year and (artist["start_year"] is None or year < artist["start_year"]):
            artist["start_year"] = year
    return found


def _row(name: str, qid: str | None, data: dict | None) -> dict:
    """Fila de la tabla artists (si no se encontró, solo el nombre: así no se vuelve a buscar hasta REFRESH_DAYS)."""
    data = data or {}
    return {
        "name": name,
        "wikidata_id": qid,
        "description": (data.get("description") or "")[:300] or None,  # límites de las columnas
        "genres": data.get("genres", []),
        "country": (data.get("country") or "")[:100] or None,
        "start_year": data.get("start_year"),
    }


def lookup_artists(client: httpx2.Client, names: list[str]) -> list[dict]:
    """Busca varios artistas: una petición de búsqueda por nombre y una consulta SPARQL para todos."""
    candidates = {name: search_candidates(client, name) for name in names}
    all_ids = list(dict.fromkeys(qid for ids in candidates.values() for qid in ids))
    artists = music_artists(client, all_ids)
    rows = []
    for name, ids in candidates.items():
        qid = next((i for i in ids if i in artists), None)
        rows.append(_row(name, qid, artists.get(qid)))
    return rows


def lookup_artist(name: str, client: httpx2.Client | None = None) -> dict:
    """Un artista (lo usa el chatbot con artistas que no tienen conciertos). Devuelve la fila de artists."""
    return lookup_artists(client or default_client(), [name])[0]


def sync_artists(client: httpx2.Client | None = None, sleep=time.sleep) -> dict:
    """Consulta en Wikidata los artistas pendientes. Devuelve {checked, found}.

    Se guarda lote a lote: si falla a mitad, lo ya guardado se conserva y al repetirlo continúa.
    `sleep` se sustituye en los tests.
    """
    names = artist_repo.artists_to_check(REFRESH_DAYS)
    if names:
        client = client or default_client()
    found = 0
    for start in range(0, len(names), BATCH_SIZE):
        if start:
            sleep(BATCH_PAUSE_S)
        rows = lookup_artists(client, names[start:start + BATCH_SIZE])
        artist_repo.save_artists(rows)
        found += sum(1 for row in rows if row["wikidata_id"])
        logger.info("Checked %d/%d artists (%d found in Wikidata)", start + len(rows), len(names), found)
    return {"checked": len(names), "found": found}


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    for name in ("httpx", "httpx2"):
        logging.getLogger(name).setLevel(logging.WARNING)
    try:
        stats = sync_artists()
    except (WikidataError, psycopg.Error) as error:
        logger.error("ERROR: %s", error)
        return 1
    logger.info("Done: %d artists checked, %d found in Wikidata. Now run the embeddings again "
                "(npm run ai:embed) so the semantic search uses them.", stats["checked"], stats["found"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
