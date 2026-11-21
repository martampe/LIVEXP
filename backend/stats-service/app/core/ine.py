"""Descarga las estadísticas hoteleras del INE y las guarda en la caché (tabla tourism_stats).

Fuentes (API JSON pública del INE, sin clave), datos mensuales por punto turístico:
  - Tabla 46298, Indicadores de Rentabilidad del Sector Hotelero: tarifa media diaria (ADR),
    lo que se paga de media por una habitación de hotel ocupada y noche.
  - Tabla 2076, Encuesta de Ocupación Hotelera: grado de ocupación por plazas (total y fin de semana).

El INE publica una vez al mes, así que se ejecuta a mano de vez en cuando:
    npm run stats:sync                                     (desde la raíz)
    docker compose exec stats python -m app.core.ine       (en Docker)
"""

import logging
import sys
import unicodedata

import httpx2
import psycopg

from app.core import config
from app.db import tourism as tourism_repo

logger = logging.getLogger("livexp.ine")

# Meses que se piden por serie: 24 asegura tener cada mes del año aunque falte alguno reciente.
MONTHS = 24

# Tabla del INE -> {concepto turístico: columna de tourism_stats}
TABLES = {
    46298: {"tarifa media diaria (adr)": "adr"},
    2076: {
        "grado de ocupacion por plazas": "occupancy",
        "grado de ocupacion por plazas en fin de semana": "weekend_occupancy",
    },
}


class IneError(Exception):
    """No se pudieron descargar o interpretar los datos del INE."""


def _key(text: str) -> str:
    """Los nombres de las variables del INE vienen con mayúsculas y acentos variables."""
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().strip().lower()


def fetch_table(client: httpx2.Client, table_id: int) -> list[dict]:
    """Series de una tabla con sus metadatos (tip=AM: variables por separado, no solo el nombre)."""
    try:
        response = client.get(f"{config.INE_API_URL}/DATOS_TABLA/{table_id}", params={"nult": MONTHS, "tip": "AM"})
        response.raise_for_status()
        series = response.json()
    except (httpx2.HTTPError, ValueError) as error:
        raise IneError(f"INE table {table_id}: {error}") from error
    if not isinstance(series, list):
        raise IneError(f"INE table {table_id}: unexpected response")
    return series


def parse_series(series: list[dict], concepts: dict[str, str]) -> list[tuple]:
    """Series del INE -> [(lugar, columna, año, mes, valor)].

    Se leen los metadatos (no el nombre de la serie, cuyo formato cambia de una tabla a otra) y
    solo se quedan: valores absolutos ("Dato", no tasas de variación), el total de categorías
    de hotel y los conceptos que nos interesan.
    """
    values = []
    for serie in series:
        meta = {_key(m.get("T3_Variable", "")): m.get("Nombre", "") for m in serie.get("MetaData", [])}
        place = meta.get("puntos turisticos")
        column = concepts.get(_key(meta.get("concepto turistico", "")))
        if not place or not column or _key(meta.get("tipo de dato", "")) != "dato":
            continue
        if _key(meta.get("tipo de categoria", "total categorias")) != "total categorias":
            continue
        for point in serie.get("Data", []):
            month = _month(point)
            # Sin valor: el INE lo oculta (secreto estadístico: muy pocos hoteles) o aún no lo tiene.
            if point.get("Valor") is None or point.get("Secreto") or month is None:
                continue
            values.append((place.strip(), column, point["Anyo"], month, point["Valor"]))
    return values


def _month(point: dict) -> int | None:
    """Mes 1-12 del dato. Con tip=AM viene como T3_Periodo "M09"; sin él, como FK_Periodo 9."""
    period = point.get("T3_Periodo")
    if isinstance(period, str) and period.startswith("M") and period[1:].isdigit():
        month = int(period[1:])
    else:
        month = point.get("FK_Periodo")
    return month if isinstance(month, int) and 1 <= month <= 12 else None


def merge_rows(values: list[tuple]) -> list[dict]:
    """Junta los valores de las distintas tablas en una fila por lugar y mes."""
    rows: dict[tuple, dict] = {}
    for place, column, year, month, value in values:
        row = rows.setdefault(
            (place, year, month),
            {"place": place, "year": year, "month": month, "adr": None, "occupancy": None, "weekend_occupancy": None},
        )
        row[column] = value
    return list(rows.values())


def sync_stats(client: httpx2.Client | None = None) -> dict:
    """Descarga las tablas y actualiza la caché. Devuelve {places, rows}."""
    client = client or httpx2.Client(timeout=config.INE_TIMEOUT_S)
    values = []
    for table_id, concepts in TABLES.items():
        values += parse_series(fetch_table(client, table_id), concepts)
    rows = merge_rows(values)
    if not rows:
        raise IneError("The INE returned no data (has the format of the tables changed?)")
    tourism_repo.save_stats(rows)
    return {"places": len({row["place"] for row in rows}), "rows": len(rows)}


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logging.getLogger("httpx2").setLevel(logging.WARNING)
    try:
        stats = sync_stats()
    except (IneError, psycopg.Error) as error:
        logger.error("ERROR: %s", error)
        return 1
    logger.info("Done: %d tourist places, %d place-months saved", stats["places"], stats["rows"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
