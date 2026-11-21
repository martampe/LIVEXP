"""Relaciona la ciudad de un concierto (como la escribe Ticketmaster) con un punto turístico del INE.

Los nombres no coinciden letra a letra:
  - acentos y mayúsculas:          "Iruña" / "IRUNA"
  - nombres bilingües con barra:   INE "Alacant/Alicante"  <->  concierto "Alicante"
  - artículo al final en el INE:   INE "Coruña, A"         <->  concierto "A Coruña"
"""

import re
import unicodedata

# "Coruña, A" -> "A Coruña"; "Palmas de Gran Canaria, Las" -> "Las Palmas de Gran Canaria"
TRAILING_ARTICLE = re.compile(r"^(?P<name>.+),\s*(?P<article>el|la|los|las|l'|o|a|os|as)$", re.IGNORECASE)


def _normalize(text: str) -> str:
    """Sin acentos, en minúsculas y con los guiones y espacios repetidos como un solo espacio."""
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[\s\-]+", " ", ascii_text).strip().lower()


def name_keys(name: str) -> set[str]:
    """Todas las formas normalizadas con las que se puede referir a un lugar."""
    keys = set()
    for part in name.split("/"):
        part = part.strip()
        if match := TRAILING_ARTICLE.match(part):
            article = match["article"]
            separator = "" if article.endswith("'") else " "
            part = f"{article}{separator}{match['name']}"
        if part:
            keys.add(_normalize(part))
    return keys


def find_place(city: str, places: list[str]) -> str | None:
    """Punto turístico del INE que corresponde a la ciudad, o None si el INE no la tiene."""
    wanted = name_keys(city)
    for place in places:
        if wanted & name_keys(place):
            return place
    return None
