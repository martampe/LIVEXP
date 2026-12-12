"""GET /recommendations?user_id=...: conciertos recomendados según los favoritos del usuario.

Lo llama el gateway con el usuario del token (el navegador nunca elige el user_id).
"""

import logging
from uuid import UUID

import psycopg
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from app.db import concerts as concert_repo

logger = logging.getLogger("livexp.ai")

router = APIRouter()


class RecommendationsResponse(BaseModel):
    basedOn: int  # favoritos que se han usado (0: no tiene favoritos, no hay con qué recomendar)
    concerts: list[dict]


@router.get("/recommendations", response_model=RecommendationsResponse)
def recommendations(user_id: UUID = Query()):
    try:
        return concert_repo.recommend_concerts(str(user_id))
    except psycopg.Error:
        logger.exception("Database error")
        raise HTTPException(status_code=503, detail="Recommendations are not available right now.")
