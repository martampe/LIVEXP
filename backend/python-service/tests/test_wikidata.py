"""Tests de la consulta a Wikidata sin red ni BD (respuestas preparadas con MockTransport)."""

from urllib.parse import parse_qs

import httpx2
import pytest

from app.core import config, wikidata
from app.db import artists as artist_repo

ITEM = "http://www.wikidata.org/entity/"


def search_result(qid, text, description=""):
    return {"id": qid, "label": text, "description": description, "match": {"type": "label", "text": text}}


# Wikidata: "Queen" puede ser el grupo (Q15862) o una reina (Q16511); "Arctic Monkeys" es Q19370.
SEARCHES = {
    "Queen": [search_result("Q16511", "queen", "female monarch"), search_result("Q15862", "Queen", "British rock band")],
    "Arctic Monkeys": [search_result("Q19370", "Arctic Monkeys"), search_result("Q999", "Arctic Monkeys tribute")],
    "Nadie": [search_result("Q5", "Nadie Conocido")],
}


def row(qid, description=None, genre=None, country=None, start=None):
    bindings = {"item": {"value": ITEM + qid}}
    for key, value in (("itemDescription", description), ("genreLabel", genre),
                       ("countryLabel", country), ("start", start)):
        if value is not None:
            bindings[key] = {"value": value}
    return bindings


# Solo los artistas musicales pasan el FILTER de la consulta: la reina (Q16511) no sale.
SPARQL_ROWS = [
    row("Q15862", "British rock band", "rock music", "United Kingdom", "1970-01-01T00:00:00Z"),
    row("Q15862", "British rock band", "glam rock", "United Kingdom", "1970-01-01T00:00:00Z"),
    row("Q19370", "English rock band", "indie rock", "United Kingdom", "2002-01-01T00:00:00Z"),
    row("Q19370", "English rock band", "garage rock", "United Kingdom", "2002-01-01T00:00:00Z"),
    row("Q19370", "English rock band", "Q123456", "United Kingdom", "2002-01-01T00:00:00Z"),  # sin etiqueta
]


class FakeWikidata:
    """Responde a la búsqueda y a SPARQL y guarda las peticiones."""

    def __init__(self, status=200):
        self.requests = []
        self.status = status

    def client(self):
        return httpx2.Client(transport=httpx2.MockTransport(self.handle))

    def handle(self, request):
        self.requests.append(request)
        if self.status != 200:
            return httpx2.Response(self.status, text="Too many requests")
        if request.url.host == "www.wikidata.org":
            return httpx2.Response(200, json={"search": SEARCHES.get(request.url.params["search"], [])})
        query = parse_qs(request.content.decode())["query"][0]
        rows = [r for r in SPARQL_ROWS if f"wd:{r['item']['value'].rsplit('/', 1)[-1]}" in query]
        return httpx2.Response(200, json={"results": {"bindings": rows}})


def test_normalize():
    assert wikidata.normalize("  Rosalía ") == wikidata.normalize("ROSALIA")
    assert wikidata.normalize("Love  of Lesbian") == "love of lesbian"


def test_search_keeps_only_exact_names():
    fake = FakeWikidata()
    assert wikidata.search_candidates(fake.client(), "Arctic Monkeys") == ["Q19370"]  # no el tributo
    assert wikidata.search_candidates(fake.client(), "Queen") == ["Q16511", "Q15862"]
    assert wikidata.search_candidates(fake.client(), "Nadie") == []


def test_lookup_artists_picks_the_music_artist_and_groups_rows():
    fake = FakeWikidata()
    rows = wikidata.lookup_artists(fake.client(), ["Queen", "Arctic Monkeys", "Nadie"])

    assert rows == [
        {"name": "Queen", "wikidata_id": "Q15862", "description": "British rock band",
         "genres": ["rock music", "glam rock"], "country": "United Kingdom", "start_year": 1970},
        {"name": "Arctic Monkeys", "wikidata_id": "Q19370", "description": "English rock band",
         "genres": ["indie rock", "garage rock"], "country": "United Kingdom", "start_year": 2002},
        # No encontrado: se guarda igual para no volver a buscarlo hasta REFRESH_DAYS.
        {"name": "Nadie", "wikidata_id": None, "description": None, "genres": [], "country": None, "start_year": None},
    ]
    sparql = [r for r in fake.requests if r.url.host == "query.wikidata.org"]
    assert len(sparql) == 1  # una sola consulta SPARQL para todo el lote


def test_errors_become_wikidata_error():
    with pytest.raises(wikidata.WikidataError):
        wikidata.lookup_artists(FakeWikidata(status=429).client(), ["Queen"])

    def refuse(request):
        raise httpx2.ConnectError("connection refused")

    with pytest.raises(wikidata.WikidataError):
        wikidata.search_candidates(httpx2.Client(transport=httpx2.MockTransport(refuse)), "Queen")


def test_user_agent_is_required(monkeypatch):
    monkeypatch.setattr(config, "WIKIDATA_USER_AGENT", "")
    with pytest.raises(wikidata.WikidataError, match="WIKIDATA_USER_AGENT"):
        wikidata.default_client()

    monkeypatch.setattr(config, "WIKIDATA_USER_AGENT", "LIVEXP/1.0 (test@example.com)")
    assert wikidata.default_client().headers["User-Agent"] == "LIVEXP/1.0 (test@example.com)"


def test_sync_artists_saves_batch_by_batch(monkeypatch):
    saved = []
    monkeypatch.setattr(artist_repo, "artists_to_check", lambda days: ["Queen", "Arctic Monkeys", "Nadie"])
    monkeypatch.setattr(artist_repo, "save_artists", saved.append)
    monkeypatch.setattr(wikidata, "BATCH_SIZE", 2)
    pauses = []

    stats = wikidata.sync_artists(FakeWikidata().client(), sleep=pauses.append)

    assert stats == {"checked": 3, "found": 2}
    assert [[r["name"] for r in batch] for batch in saved] == [["Queen", "Arctic Monkeys"], ["Nadie"]]
    assert pauses == [wikidata.BATCH_PAUSE_S]  # pausa entre lotes, no antes del primero


def test_sync_without_pending_artists_needs_no_client(monkeypatch):
    monkeypatch.setattr(artist_repo, "artists_to_check", lambda days: [])
    monkeypatch.setattr(config, "WIKIDATA_USER_AGENT", "")  # no hace falta: no se consulta nada
    assert wikidata.sync_artists() == {"checked": 0, "found": 0}
