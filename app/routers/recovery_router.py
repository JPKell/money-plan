"""
Purpose: Expose thin HTTP endpoints for behavioral trigger logs and daily abstinence check-ins.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_recovery_router.py
Invariants: All endpoints require AuthContext and delegate recovery logic to RecoveryService.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.recovery_repository import RecoveryRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auth import AuthContext
from app.schemas.recovery import (
    AbstinenceCheckinCreate,
    AbstinenceCheckinRead,
    StreakSummary,
    TriggerLogCreate,
    TriggerLogRead,
    TriggerLogUpdate,
    TriggerPatternSummary,
)
from app.services.auth_service import require_auth_context
from app.services.recovery_service import RecoveryService

router = APIRouter(prefix="/api/recovery", tags=["recovery"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


def _build_service(db: Session) -> RecoveryService:
    return RecoveryService(RecoveryRepository(db), UserRepository(db))


@router.post("/triggers", response_model=TriggerLogRead, status_code=status.HTTP_201_CREATED)
def log_trigger(payload: TriggerLogCreate, auth: CurrentAuth, db: DbSession) -> TriggerLogRead:
    """Record a spending trigger event."""
    return _build_service(db).log_trigger(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/triggers", response_model=list[TriggerLogRead])
def list_triggers(
    auth: CurrentAuth,
    db: DbSession,
    window_days: Annotated[int, Query(ge=1, le=365)] = 30,
) -> list[TriggerLogRead]:
    """List recent trigger logs for the authenticated user."""
    return _build_service(db).list_triggers(
        auth.actor_user_id, auth.actor_user_id, window_days=window_days
    )


@router.patch("/triggers/{trigger_id}", response_model=TriggerLogRead)
def update_trigger(
    trigger_id: str, payload: TriggerLogUpdate, auth: CurrentAuth, db: DbSession
) -> TriggerLogRead:
    """Update a trigger log belonging to the authenticated user."""
    return _build_service(db).update_trigger(
        auth.actor_user_id, auth.actor_user_id, trigger_id, payload
    )


@router.delete("/triggers/{trigger_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_trigger(trigger_id: str, auth: CurrentAuth, db: DbSession) -> None:
    """Completely delete a trigger log belonging to the authenticated user."""
    _build_service(db).delete_trigger(auth.actor_user_id, auth.actor_user_id, trigger_id)


@router.get("/triggers/summary", response_model=TriggerPatternSummary)
def summarize_triggers(
    auth: CurrentAuth,
    db: DbSession,
    window_days: Annotated[int, Query(ge=1, le=365)] = 30,
) -> TriggerPatternSummary:
    """Compute time-windowed trigger pattern aggregations."""
    return _build_service(db).summarize_triggers(
        auth.actor_user_id, auth.actor_user_id, window_days=window_days
    )


@router.post(
    "/checkins", response_model=AbstinenceCheckinRead, status_code=status.HTTP_201_CREATED
)
def submit_checkin(
    payload: AbstinenceCheckinCreate, auth: CurrentAuth, db: DbSession
) -> AbstinenceCheckinRead:
    """Submit a daily zero-debting check-in (unique per user per day)."""
    return _build_service(db).submit_checkin(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/streaks", response_model=StreakSummary)
def get_streak_summary(
    auth: CurrentAuth,
    db: DbSession,
    month_year: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}$")] = None,
) -> StreakSummary:
    """Return consecutive streak metrics and calendar-month summary in user's timezone."""
    return _build_service(db).get_streak_summary(
        auth.actor_user_id, auth.actor_user_id, month_year=month_year
    )
