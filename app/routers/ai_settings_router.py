"""
Purpose: Expose thin HTTP endpoints for reading and updating per-user Receipt AI settings.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_ai_settings_service.py
Invariants: Requires authenticated AuthContext; never returns plaintext API keys.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.ai_settings_repository import AISettingsRepository
from app.schemas.ai_settings import AISettingsRead, AISettingsUpdate, AIWarmupRead
from app.schemas.auth import AuthContext
from app.services.ai_settings_service import AISettingsService
from app.services.auth_service import require_auth_context

router = APIRouter(prefix="/api/settings", tags=["settings"])


def _ai_settings_service(db: Session) -> AISettingsService:
    return AISettingsService(AISettingsRepository(db))


@router.get("/ai", response_model=AISettingsRead)
def get_ai_settings(
    auth: Annotated[AuthContext, Depends(require_auth_context)],
    db: Annotated[Session, Depends(get_db)],
) -> AISettingsRead:
    """Return the authenticated user's Receipt AI settings."""
    return _ai_settings_service(db).get_settings(auth.actor_user_id, auth.actor_user_id)


@router.put("/ai", response_model=AISettingsRead)
def update_ai_settings(
    payload: AISettingsUpdate,
    auth: Annotated[AuthContext, Depends(require_auth_context)],
    db: Annotated[Session, Depends(get_db)],
) -> AISettingsRead:
    """Update the authenticated user's Receipt AI provider, endpoint, model, or API key."""
    return _ai_settings_service(db).update_settings(
        auth.actor_user_id, auth.actor_user_id, payload
    )


@router.post("/ai/warmup", response_model=AIWarmupRead)
def warmup_ai_model(
    auth: Annotated[AuthContext, Depends(require_auth_context)],
    db: Annotated[Session, Depends(get_db)],
) -> AIWarmupRead:
    """Pre-load the authenticated user's configured Vision AI model into memory."""
    return _ai_settings_service(db).warmup_model(auth.actor_user_id, auth.actor_user_id)
