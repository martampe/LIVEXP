"""POST /chat: chatbot de búsqueda de conciertos (lo llama el gateway, no el navegador)."""

import logging
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator

from app.core import chatbot

logger = logging.getLogger("livexp.ai")

router = APIRouter()

MAX_MESSAGES = 20


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=4000)


class ChatRequest(BaseModel):
    messages: list[Message] = Field(min_length=1, max_length=MAX_MESSAGES)

    @field_validator("messages")
    @classmethod
    def last_is_user(cls, messages: list[Message]) -> list[Message]:
        if messages[-1].role != "user":
            raise ValueError("The last message must be from the user")
        return messages


class ChatResponse(BaseModel):
    reply: str
    concerts: list[dict] | None  # None: en este turno no se buscó (el mapa no cambia)


# def (no async): FastAPI lo ejecuta en un hilo aparte, así las llamadas a Gemini y a la BD
# no bloquean al resto de peticiones.
@router.post("/chat", response_model=ChatResponse)
def chat(request: ChatRequest):
    try:
        return chatbot.chat([m.model_dump() for m in request.messages])
    except chatbot.ChatError:
        logger.exception("Chat error")
        raise HTTPException(status_code=502, detail="The assistant could not answer. Please try again.")
