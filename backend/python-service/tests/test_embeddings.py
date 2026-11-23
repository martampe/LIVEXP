"""Tests de la generación de embeddings sin llamar a Gemini ni a la BD."""

import pytest
from google.genai import errors, types

from app.core import config
from app.core import embeddings
from app.db import embeddings as embedding_repo

DIM = config.EMBEDDING_DIM


def concert(concert_id, name="Rock Night", **extra):
    row = {
        "concert_id": concert_id, "name": name, "artist": "The Band", "genre": "Rock", "subgenre": "Hard Rock",
        "content_hash": None, "model": None,
    }
    return row | extra


class FakeGemini:
    """Devuelve un vector de la dimensión pedida por cada texto y guarda las peticiones."""

    def __init__(self, error=None, dim=DIM):
        self.requests = []
        self.error = error
        self.dim = dim
        self.models = self

    def embed_content(self, *, model, contents, config):
        self.requests.append({"model": model, "contents": list(contents), "config": config})
        if self.error:
            raise self.error
        return types.EmbedContentResponse(
            embeddings=[types.ContentEmbedding(values=[0.5] * self.dim) for _ in contents]
        )


@pytest.fixture
def db(monkeypatch):
    """Sustituye la BD: `db.concerts` es lo que hay; `db.saved` lo que se guarda en cada lote."""

    class FakeDb:
        concerts = []
        saved = []

    monkeypatch.setattr(embedding_repo, "upcoming_concerts", lambda: FakeDb.concerts)
    monkeypatch.setattr(embedding_repo, "save_embeddings", lambda rows, model: FakeDb.saved.append((rows, model)))
    FakeDb.concerts, FakeDb.saved = [], []
    return FakeDb


def test_concert_text():
    assert embeddings.concert_text(concert("c-1")) == (
        "Rock Night\nArtist: The Band\nGenre: Rock, Hard Rock"
    )  # sin el lugar: no dice nada de la música y sesgaría las recomendaciones hacia la misma ciudad


def test_concert_text_skips_empty_and_repeated_fields():
    row = concert("c-1", name="Rosalía", artist="Rosalía", genre="Pop", subgenre="Pop")
    assert embeddings.concert_text(row) == "Rosalía\nGenre: Pop"


def test_concert_text_with_wikidata_artist():
    row = concert(
        "c-1", artist_description="English rock band", artist_genres=["indie rock", "garage rock"],
        artist_country="United Kingdom", artist_start_year=2002,
    )
    assert embeddings.concert_text(row) == (
        "Rock Night\nArtist: The Band\nGenre: Rock, Hard Rock\n"
        "About the artist: English rock band\nArtist styles: indie rock, garage rock\n"
        "Artist origin: United Kingdom, since 2002"
    )


def test_concert_text_with_partial_wikidata_artist():
    row = concert("c-1", artist_description=None, artist_genres=[], artist_country=None, artist_start_year=1990)
    assert "Artist origin: since 1990" in embeddings.concert_text(row)
    assert "About the artist" not in embeddings.concert_text(row)


def test_new_concerts_are_embedded(db):
    db.concerts = [concert("c-1"), concert("c-2")]
    gemini = FakeGemini()

    assert embeddings.sync_embeddings(client=gemini) == {"total": 2, "updated": 2}

    request = gemini.requests[0]
    assert request["config"].task_type == "RETRIEVAL_DOCUMENT"
    assert request["config"].output_dimensionality == DIM
    rows, model = db.saved[0]
    assert model == config.EMBEDDING_MODEL
    assert [r[0] for r in rows] == ["c-1", "c-2"]
    assert rows[0][2] == embeddings.content_hash(embeddings.concert_text(db.concerts[0]))


def test_unchanged_concerts_are_skipped(db):
    up_to_date = concert("c-1")
    up_to_date |= {"content_hash": embeddings.content_hash(embeddings.concert_text(up_to_date)),
                   "model": config.EMBEDDING_MODEL}
    changed = concert("c-2", content_hash="old-hash", model=config.EMBEDDING_MODEL)
    other_model = concert("c-3")
    other_model |= {"content_hash": embeddings.content_hash(embeddings.concert_text(other_model)),
                    "model": "old-model"}
    db.concerts = [up_to_date, changed, other_model]

    assert embeddings.sync_embeddings(client=FakeGemini()) == {"total": 3, "updated": 2}
    assert [r[0] for r in db.saved[0][0]] == ["c-2", "c-3"]


def test_nothing_to_do_does_not_call_gemini(db):
    gemini = FakeGemini()
    assert embeddings.sync_embeddings(client=gemini) == {"total": 0, "updated": 0}
    assert gemini.requests == []


def test_batches(db):
    db.concerts = [concert(f"c-{i}") for i in range(embeddings.BATCH_SIZE + 1)]
    gemini = FakeGemini()
    embeddings.sync_embeddings(client=gemini)
    assert [len(r["contents"]) for r in gemini.requests] == [embeddings.BATCH_SIZE, 1]
    assert len(db.saved) == 2  # se guarda lote a lote


def test_gemini_error(db):
    db.concerts = [concert("c-1")]
    gemini = FakeGemini(error=errors.ClientError(403, {"error": {"code": 403, "message": "bad key"}}))
    with pytest.raises(embeddings.EmbeddingError, match="403"):
        embeddings.sync_embeddings(client=gemini)
    assert db.saved == []


QUOTA_ERROR = errors.ClientError(429, {"error": {"code": 429, "message": "quota"}})


class FlakyGemini(FakeGemini):
    """Falla por cuota las primeras `failures` veces y luego funciona."""

    def __init__(self, failures):
        super().__init__()
        self.failures = failures

    def embed_content(self, **kwargs):
        if self.failures:
            self.failures -= 1
            self.requests.append(kwargs)
            raise QUOTA_ERROR
        return super().embed_content(**kwargs)


def test_quota_error_waits_and_retries(db):
    db.concerts = [concert("c-1")]
    waits = []
    gemini = FlakyGemini(failures=2)
    assert embeddings.sync_embeddings(client=gemini, sleep=waits.append) == {"total": 1, "updated": 1}
    assert waits == [embeddings.RATE_LIMIT_WAIT_S] * 2
    assert len(db.saved) == 1


def test_quota_error_gives_up_after_retries(db):
    db.concerts = [concert("c-1")]
    waits = []
    gemini = FlakyGemini(failures=embeddings.RATE_LIMIT_RETRIES + 1)
    with pytest.raises(embeddings.RateLimitError):
        embeddings.sync_embeddings(client=gemini, sleep=waits.append)
    assert len(waits) == embeddings.RATE_LIMIT_RETRIES
    assert db.saved == []


def test_wrong_dimension_is_an_error(db):
    db.concerts = [concert("c-1")]
    with pytest.raises(embeddings.EmbeddingError):
        embeddings.sync_embeddings(client=FakeGemini(dim=3072))
    assert db.saved == []


def test_embed_query_uses_query_task_type():
    gemini = FakeGemini()
    assert len(embeddings.embed_query(gemini, "quiet acoustic music")) == DIM
    assert gemini.requests[0]["config"].task_type == "RETRIEVAL_QUERY"
    assert gemini.requests[0]["contents"] == ["quiet acoustic music"]
