"""Configuración del servicio de IA (variables de entorno, ver .env.example)."""

import os
from pathlib import Path

from dotenv import load_dotenv

# Carga backend/python-service/.env sin importar desde qué carpeta se arranque.
load_dotenv(Path(__file__).resolve().parents[2] / ".env")

# GEMINI_API_KEY la lee directamente el SDK de Gemini (google-genai).
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
# Segundos máximos por llamada a Gemini.
GEMINI_TIMEOUT_S = float(os.getenv("GEMINI_TIMEOUT_S", "30"))

# Modelo de embeddings para la búsqueda semántica (ver app/core/embeddings.py).
EMBEDDING_MODEL = os.getenv("GEMINI_EMBEDDING_MODEL", "gemini-embedding-001")
# No es configurable: tiene que coincidir con vector(768) de concert_embeddings en db/init.sql.
EMBEDDING_DIM = 768

# Servicio de estadísticas del INE (backend/stats-service). En Docker: http://stats:8000.
STATS_SERVICE_URL = os.getenv("STATS_SERVICE_URL", "http://127.0.0.1:8001")
STATS_TIMEOUT_S = float(os.getenv("STATS_TIMEOUT_S", "10"))

# Wikidata (datos de los artistas, ver app/core/wikidata.py). Wikimedia exige un User-Agent que
# identifique la aplicación con un contacto (email o URL); sin él responde 403.
# https://meta.wikimedia.org/wiki/User-Agent_policy
WIKIDATA_USER_AGENT = os.getenv("WIKIDATA_USER_AGENT", "").strip()
WIKIDATA_TIMEOUT_S = float(os.getenv("WIKIDATA_TIMEOUT_S", "20"))

# Misma base de datos que el gateway (mismos nombres de variables).
DB = {
    "user": os.getenv("DB_USER", "postgres"),
    "password": os.getenv("DB_PASSWORD", ""),
    "host": os.getenv("DB_HOST", "localhost"),
    "port": int(os.getenv("DB_PORT", "5432")),
    "dbname": os.getenv("DB_NAME", "livehub"),
}

# Zona horaria para saber qué día es "hoy" o "este fin de semana" (los conciertos son de España).
TIMEZONE = os.getenv("APP_TIMEZONE", "Europe/Madrid")
