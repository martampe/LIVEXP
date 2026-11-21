"""Servicio de estadísticas de LIVEXP (FastAPI).

Datos públicos del INE sobre hoteles (precio medio y ocupación) en las ciudades de los conciertos,
para quien viaja a un concierto fuera de su zona. Por eso la app se limita a España: el INE solo
tiene datos de aquí.

Es interno: no se publica a internet. Lo llama el servicio de IA (chatbot).
Arrancar en local:  uv run uvicorn main:app --host 127.0.0.1 --port 8001 --reload
"""

from fastapi import FastAPI

from app.api.tourism import router as tourism_router

app = FastAPI(title="LIVEXP statistics service")
app.include_router(tourism_router)


@app.get("/health")
def health():
    return {"status": "ok"}
