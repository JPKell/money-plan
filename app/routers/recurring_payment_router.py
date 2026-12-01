"""
Purpose: Expose thin HTTP endpoints for recurring monthly payment calendar CRUD and log-paid actions.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_recurring_payment_router.py
Invariants: All endpoints require authenticated AuthContext and delegate logic to RecurringPaymentService.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.account_repository import AccountRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.recurring_payment_repository import RecurringPaymentRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.schemas.auth import AuthContext
from app.schemas.recurring_payment import (
    RecurringPaymentCreate,
    RecurringPaymentLogRequest,
    RecurringPaymentRead,
    RecurringPaymentUpdate,
)
from app.schemas.spending_plan import TransactionRead
from app.services.auth_service import require_auth_context
from app.services.income_service import IncomeService
from app.services.recurring_payment_service import RecurringPaymentService
from app.services.spending_plan_service import SpendingPlanService

router = APIRouter(prefix="/api/recurring-payments", tags=["recurring-payments"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


def _build_service(db: Session) -> RecurringPaymentService:
    plan_svc = SpendingPlanService(
        SpendingPlanRepository(db), IncomeService(IncomeRepository(db))
    )
    return RecurringPaymentService(
        RecurringPaymentRepository(db), plan_svc, AccountRepository(db)
    )


@router.post("", response_model=RecurringPaymentRead, status_code=status.HTTP_201_CREATED)
def create_recurring_payment(
    payload: RecurringPaymentCreate, auth: CurrentAuth, db: DbSession
) -> RecurringPaymentRead:
    """Create a recurring monthly payment for the authenticated user."""
    return _build_service(db).create_payment(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("", response_model=list[RecurringPaymentRead])
def list_recurring_payments(
    auth: CurrentAuth,
    db: DbSession,
    include_inactive: Annotated[bool, Query()] = True,
) -> list[RecurringPaymentRead]:
    """List recurring monthly payments belonging to the authenticated user."""
    return _build_service(db).list_payments(
        auth.actor_user_id, auth.actor_user_id, include_inactive=include_inactive
    )


@router.patch("/{payment_id}", response_model=RecurringPaymentRead)
def update_recurring_payment(
    payment_id: str, payload: RecurringPaymentUpdate, auth: CurrentAuth, db: DbSession
) -> RecurringPaymentRead:
    """Update an existing recurring monthly payment."""
    return _build_service(db).update_payment(
        auth.actor_user_id, auth.actor_user_id, payment_id, payload
    )


@router.delete("/{payment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_recurring_payment(payment_id: str, auth: CurrentAuth, db: DbSession) -> None:
    """Completely delete a recurring monthly payment template."""
    _build_service(db).delete_payment(auth.actor_user_id, auth.actor_user_id, payment_id)


@router.post(
    "/{payment_id}/log-paid",
    response_model=TransactionRead,
    status_code=status.HTTP_201_CREATED,
)
def log_recurring_payment_paid(
    payment_id: str,
    payload: RecurringPaymentLogRequest,
    auth: CurrentAuth,
    db: DbSession,
) -> TransactionRead:
    """Record a recurring monthly payment as an expense transaction for the requested month."""
    return _build_service(db).log_paid(auth.actor_user_id, auth.actor_user_id, payment_id, payload)
