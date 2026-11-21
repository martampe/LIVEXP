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
