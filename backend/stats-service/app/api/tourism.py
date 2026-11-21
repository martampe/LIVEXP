"""GET /tourism?city=...: estadísticas hoteleras del INE de una ciudad (lo llaman otros servicios)."""

import logging

import psycopg
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from app.core.places import find_place
from app.db import tourism as tourism_repo

logger = logging.getLogger("livexp.stats")

router = APIRouter()

SOURCE = "INE: Encuesta de Ocupación Hotelera e Indicadores de Rentabilidad del Sector Hotelero"


class MonthStats(BaseModel):
    year: int
    month: int
    adr: float | None               # € por habitación ocupada y noche
    occupancy: float | None         # % de plazas ocupadas
    weekendOccupancy: float | None  # % de plazas ocupadas en fin de semana


class TourismResponse(BaseModel):
    city: str
    place: str  # nombre del punto turístico en el INE
    source: str
    months: list[MonthStats]  # últimos 12 meses publicados, del más antiguo al más reciente


def _number(value) -> float | None:
    return None if value is None else float(value)


# La ciudad va como parámetro (?city=) y no en la ruta porque hay nombres con barra: "Pamplona/Iruña".
@router.get("/tourism", response_model=TourismResponse, responses={404: {"description": "No INE data for the city"}})
def tourism(city: str = Query(min_length=1, max_length=100)):
    city = city.strip()
    try:
        place = find_place(city, tourism_repo.list_places())
        rows = tourism_repo.last_months(place) if place else []
    except psycopg.Error:
        logger.exception("Database error")
        raise HTTPException(status_code=503, detail="Statistics are not available right now.")
    if not rows:
        raise HTTPException(status_code=404, detail=f"The INE has no hotel statistics for {city}.")
    return {
        "city": city,
        "place": place,
        "source": SOURCE,
        "months": [
            {
                "year": row["year"],
                "month": row["month"],
                "adr": _number(row["adr"]),
                "occupancy": _number(row["occupancy"]),
                "weekendOccupancy": _number(row["weekend_occupancy"]),
            }
            for row in rows
        ],
    }
