"""Configuración del servicio de estadísticas (variables de entorno, ver .env.example)."""

import os
from pathlib import Path

from dotenv import load_dotenv

# Carga backend/stats-service/.env sin importar desde qué carpeta se arranque.
load_dotenv(Path(__file__).resolve().parents[2] / ".env")

# API JSON pública del INE (Tempus3): no necesita clave.
INE_API_URL = os.getenv("INE_API_URL", "https://servicios.ine.es/wstempus/js/ES")
INE_TIMEOUT_S = float(os.getenv("INE_TIMEOUT_S", "60"))

# Misma base de datos que el resto de servicios (mismos nombres de variables).
DB = {
    "user": os.getenv("DB_USER", "postgres"),
    "password": os.getenv("DB_PASSWORD", ""),
    "host": os.getenv("DB_HOST", "localhost"),
    "port": int(os.getenv("DB_PORT", "5432")),
    "dbname": os.getenv("DB_NAME", "livehub"),
}
