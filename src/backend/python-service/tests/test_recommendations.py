"""Tests de GET /recommendations sin BD (la consulta se sustituye por una falsa)."""

import psycopg
import pytest
from fastapi.testclient import TestClient

import main
from app.db import concerts as concert_repo

USER_ID = "8f14e45f-ceea-467a-9575-6f0b3e2b3c11"
CONCERT = {"id": "c-1", "name": "Rock Night", "artist": "The Band"}


@pytest.fixture
def api():
    return TestClient(main.app)


def test_recommendations(api, monkeypatch):
    calls = []

    def fake_recommend(user_id):
        calls.append(user_id)
        return {"basedOn": 3, "concerts": [CONCERT]}

    monkeypatch.setattr(concert_repo, "recommend_concerts", fake_recommend)
    res = api.get("/recommendations", params={"user_id": USER_ID})

    assert res.status_code == 200
    assert res.json() == {"basedOn": 3, "concerts": [CONCERT]}
    assert calls == [USER_ID]


def test_recommendations_need_a_valid_user_id(api):
    assert api.get("/recommendations").status_code == 422
    assert api.get("/recommendations", params={"user_id": "1 OR 1=1"}).status_code == 422


def test_recommendations_database_error(api, monkeypatch):
    def fail(user_id):
        raise psycopg.OperationalError("db down")

    monkeypatch.setattr(concert_repo, "recommend_concerts", fail)
    res = api.get("/recommendations", params={"user_id": USER_ID})
    assert res.status_code == 503
