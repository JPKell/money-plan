"""
Purpose: Expose thin HTTP endpoints for reading and saving the authenticated user's persistent notepad.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_notepad_router.py
Invariants: All endpoints require AuthContext and delegate business logic to NotepadService.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.notepad_repository import NotepadRepository
from app.schemas.auth import AuthContext
from app.schemas.notepad import NotepadRead, NotepadUpdate
from app.services.auth_service import require_auth_context
from app.services.notepad_service import NotepadService

router = APIRouter(prefix="/api/notepad", tags=["notepad"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


@router.get("", response_model=NotepadRead)
def get_notepad(auth: CurrentAuth, db: DbSession) -> NotepadRead:
    """Fetch the authenticated user's persistent notepad (initializing empty on first use)."""
    svc = NotepadService(NotepadRepository(db))
    return svc.get_notepad(auth.actor_user_id, auth.actor_user_id)


@router.put("", response_model=NotepadRead)
def save_notepad(payload: NotepadUpdate, auth: CurrentAuth, db: DbSession) -> NotepadRead:
    """Save the authenticated user's persistent notepad content."""
    svc = NotepadService(NotepadRepository(db))
    return svc.save_notepad(auth.actor_user_id, auth.actor_user_id, payload)
