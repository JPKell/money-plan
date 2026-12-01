"""
Purpose: Expose thin HTTP endpoints for recording, listing, editing, and deleting credit scores.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_credit_score_router.py
Invariants: All endpoints require authenticated AuthContext and delegate logic to CreditScoreService.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.credit_score_repository import CreditScoreRepository
from app.schemas.auth import AuthContext
from app.schemas.credit_score import CreditScoreCreate, CreditScoreRead, CreditScoreUpdate
from app.services.auth_service import require_auth_context
from app.services.credit_score_service import CreditScoreService

router = APIRouter(prefix="/api/credit-scores", tags=["credit-scores"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


def _build_service(db: Session) -> CreditScoreService:
    return CreditScoreService(CreditScoreRepository(db))


@router.post("", response_model=CreditScoreRead, status_code=status.HTTP_201_CREATED)
def create_credit_score(
    payload: CreditScoreCreate, auth: CurrentAuth, db: DbSession
) -> CreditScoreRead:
    """Record a new credit score reading for the authenticated user."""
    return _build_service(db).create_entry(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("", response_model=list[CreditScoreRead])
def list_credit_scores(auth: CurrentAuth, db: DbSession) -> list[CreditScoreRead]:
    """List all credit score readings belonging to the authenticated user."""
    return _build_service(db).list_entries(auth.actor_user_id, auth.actor_user_id)


@router.patch("/{entry_id}", response_model=CreditScoreRead)
def update_credit_score(
    entry_id: str, payload: CreditScoreUpdate, auth: CurrentAuth, db: DbSession
) -> CreditScoreRead:
    """Update an existing credit score reading."""
    return _build_service(db).update_entry(
        auth.actor_user_id, auth.actor_user_id, entry_id, payload
    )


@router.delete("/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_credit_score(entry_id: str, auth: CurrentAuth, db: DbSession) -> None:
    """Completely delete a credit score reading."""
    _build_service(db).delete_entry(auth.actor_user_id, auth.actor_user_id, entry_id)
