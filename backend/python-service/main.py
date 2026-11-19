"""Servicio de IA de LIVEXP (FastAPI).

Es interno: no se publica a internet. El gateway comprueba la sesión del usuario y le reenvía
POST /api/v1/chat -> POST /chat.

Arrancar en local:  uv run uvicorn main:app --host 127.0.0.1 --port 8000 --reload
"""

from fastapi import FastAPI

from app.api.chat import router as chat_router

app = FastAPI(title="LIVEXP AI service")
app.include_router(chat_router)


@app.get("/health")
def health():
    return {"status": "ok"}
