"""Tests del servicio de estadísticas sin llamar al INE ni a la BD."""

import httpx2
import psycopg
import pytest
from fastapi.testclient import TestClient

import main
from app.core import ine
from app.core.places import find_place, name_keys
from app.db import tourism as tourism_repo


def serie(place, concept, values, data_type="Dato", category="Total categorías"):
    """Serie con el mismo formato que DATOS_TABLA?tip=AM del INE."""
    meta = [
        {"T3_Variable": "PUNTOS TURISTÍCOS", "Nombre": place},
        {"T3_Variable": "Concepto turístico", "Nombre": concept},
        {"T3_Variable": "TIPO DE CATEGORIA", "Nombre": category},
        {"T3_Variable": "Tipo de dato", "Nombre": data_type},
    ]
    data = [{"Anyo": year, "T3_Periodo": f"M{month:02d}", "T3_TipoDato": "Provisional", "Valor": value}
            for year, month, value in values]
    return {"Nombre": f"{place}. {concept}.", "MetaData": meta, "Data": data}


ADR_TABLE = [
    serie("Bilbao", "Tarifa media diaria (ADR)", [(2026, 9, 120.5), (2026, 3, 98.0)]),
    serie("Bilbao", "Tarifa media diaria (ADR)", [(2026, 9, 7.1)], data_type="Tasa de variación interanual"),
]
OCCUPANCY_TABLE = [
    serie("Bilbao", "Grado de ocupación por plazas", [(2026, 9, 76.38)]),
    serie("Bilbao", "Grado de ocupación por plazas en fin de semana", [(2026, 9, 84.86)]),
    serie("Bilbao", "Número de plazas estimadas", [(2026, 9, 10501.0)]),
    serie("Bilbao", "Grado de ocupación por plazas", [(2026, 9, 99.0)], category="Cinco estrellas"),
]


# ---- Nombres de lugares ----

@pytest.mark.parametrize("city, place", [
    ("Bilbao", "Bilbao"),
    ("bilbao ", "Bilbao"),
    ("A Coruña", "Coruña, A"),
    ("Alicante", "Alacant/Alicante"),
    ("Pamplona/Iruña", "Pamplona/Iruña"),
    ("Pamplona", "Pamplona/Iruña"),
    ("Las Palmas de Gran Canaria", "Palmas de Gran Canaria, Las"),
    ("Vitoria Gasteiz", "Vitoria-Gasteiz"),
    ("L'Hospitalet de Llobregat", "Hospitalet de Llobregat, L'"),
])
def test_find_place(city, place):
    places = ["Alacant/Alicante", "Bilbao", "Coruña, A", "Hospitalet de Llobregat, L'", "Palmas de Gran Canaria, Las",
              "Pamplona/Iruña", "Vitoria-Gasteiz"]
    assert find_place(city, places) == place


def test_find_place_unknown_city():
    assert find_place("Benalup-Casas Viejas", ["Bilbao", "Madrid"]) is None


def test_name_keys():
    assert name_keys("Coruña, A") == {"a coruna"}
    assert name_keys("Alacant/Alicante") == {"alacant", "alicante"}


# ---- Lectura de las tablas del INE ----

def test_parse_series_keeps_only_values_of_the_wanted_concepts():
    assert ine.parse_series(ADR_TABLE, ine.TABLES[46298]) == [
        ("Bilbao", "adr", 2026, 9, 120.5),
        ("Bilbao", "adr", 2026, 3, 98.0),
    ]
    assert ine.parse_series(OCCUPANCY_TABLE, ine.TABLES[2076]) == [
        ("Bilbao", "occupancy", 2026, 9, 76.38),
        ("Bilbao", "weekend_occupancy", 2026, 9, 84.86),
    ]


def test_parse_series_skips_secret_and_empty_values():
    table = [serie("Bilbao", "Tarifa media diaria (ADR)", [(2026, 9, None)])]
    table[0]["Data"].append({"Anyo": 2026, "FK_Periodo": 8, "Valor": 50.0, "Secreto": True})
    table[0]["Data"].append({"Anyo": 2026, "T3_Periodo": "A", "Valor": 50.0})  # dato anual, no mensual
    assert ine.parse_series(table, ine.TABLES[46298]) == []


def test_parse_series_accepts_numeric_period():
    table = [serie("Bilbao", "Tarifa media diaria (ADR)", [])]
    table[0]["Data"].append({"Anyo": 2026, "FK_Periodo": 3, "Valor": 98.0})  # formato sin tip=AM
    assert ine.parse_series(table, ine.TABLES[46298]) == [("Bilbao", "adr", 2026, 3, 98.0)]


def test_sync_merges_tables_into_one_row_per_month(monkeypatch):
    saved = []
    monkeypatch.setattr(tourism_repo, "save_stats", saved.extend)
    tables = {"46298": ADR_TABLE, "2076": OCCUPANCY_TABLE}

    def handler(request):
        assert request.url.params["tip"] == "AM"
        return httpx2.Response(200, json=tables[request.url.path.rsplit("/", 1)[1]])

    client = httpx2.Client(transport=httpx2.MockTransport(handler))
    assert ine.sync_stats(client) == {"places": 1, "rows": 2}
    assert sorted(saved, key=lambda r: r["month"]) == [
        {"place": "Bilbao", "year": 2026, "month": 3, "adr": 98.0, "occupancy": None, "weekend_occupancy": None},
        {"place": "Bilbao", "year": 2026, "month": 9, "adr": 120.5, "occupancy": 76.38, "weekend_occupancy": 84.86},
    ]


def test_sync_ine_down(monkeypatch):
    monkeypatch.setattr(tourism_repo, "save_stats", lambda rows: pytest.fail("nothing should be saved"))
    client = httpx2.Client(transport=httpx2.MockTransport(lambda request: httpx2.Response(503)))
    with pytest.raises(ine.IneError):
        ine.sync_stats(client)


def test_sync_without_data_is_an_error(monkeypatch):
    monkeypatch.setattr(tourism_repo, "save_stats", lambda rows: pytest.fail("nothing should be saved"))
    client = httpx2.Client(transport=httpx2.MockTransport(lambda request: httpx2.Response(200, json=[])))
    with pytest.raises(ine.IneError):
        ine.sync_stats(client)


# ---- API ----

@pytest.fixture
def api(monkeypatch):
    monkeypatch.setattr(tourism_repo, "list_places", lambda: ["Bilbao", "Coruña, A"])
    monkeypatch.setattr(tourism_repo, "last_months", lambda place: [
        {"year": 2026, "month": 8, "adr": 130, "occupancy": 88.26, "weekend_occupancy": None},
        {"year": 2026, "month": 9, "adr": 120.5, "occupancy": 76.38, "weekend_occupancy": 84.86},
    ] if place == "Bilbao" else [])
    return TestClient(main.app)


def test_api_tourism(api):
    res = api.get("/tourism", params={"city": " bilbao "})
    assert res.status_code == 200
    body = res.json()
    assert body["city"] == "bilbao"
    assert body["place"] == "Bilbao"
    assert "INE" in body["source"]
    assert body["months"][-1] == {"year": 2026, "month": 9, "adr": 120.5, "occupancy": 76.38, "weekendOccupancy": 84.86}


@pytest.mark.parametrize("city", ["Benalup-Casas Viejas", "A Coruña"])  # sin lugar / lugar sin datos
def test_api_tourism_not_found(api, city):
    assert api.get("/tourism", params={"city": city}).status_code == 404


@pytest.mark.parametrize("params", [{}, {"city": ""}, {"city": "x" * 101}])
def test_api_tourism_validation(api, params):
    assert api.get("/tourism", params=params).status_code == 422


def test_api_tourism_database_error(api, monkeypatch):
    def broken():
        raise psycopg.OperationalError("connection refused")

    monkeypatch.setattr(tourism_repo, "list_places", broken)
    assert api.get("/tourism", params={"city": "Bilbao"}).status_code == 503
