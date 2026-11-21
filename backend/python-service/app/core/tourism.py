"""Cliente del servicio de estadísticas (backend/stats-service): datos hoteleros del INE.

El chatbot no conoce precios de hoteles: los pide aquí cuando el usuario pregunta, por ejemplo,
"¿cuánto cuesta dormir en Bilbao en marzo?".
"""

import httpx2

from app.core import config


class TourismError(Exception):
    """El servicio de estadísticas no responde o devuelve un error."""


def get_hotel_stats(city: str, client: httpx2.Client | None = None) -> dict | None:
    """Últimos 12 meses publicados por el INE para la ciudad, o None si el INE no la tiene."""
    client = client or httpx2.Client(timeout=config.STATS_TIMEOUT_S)
    try:
        response = client.get(f"{config.STATS_SERVICE_URL}/tourism", params={"city": city})
    except httpx2.HTTPError as error:
        raise TourismError(f"Statistics service unavailable: {error}") from error
    if response.status_code == 404:
        return None
    if response.status_code != 200:
        raise TourismError(f"Statistics service error {response.status_code}")
    return response.json()
