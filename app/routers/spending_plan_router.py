"""
Purpose: Expose thin HTTP endpoints for spending plans, customizable categories, ledger, and receipts.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_spending_plan_router.py
Invariants: All endpoints enforce authenticated AuthContext and delegate logic to SpendingPlanService.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.income_repository import IncomeRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.schemas.auth import AuthContext
from app.schemas.spending_plan import (
    BudgetCategoryCreate,
    BudgetCategoryRead,
    BudgetCategoryUpdate,
    CategoryDeleteResult,
    ReceiptConfirmRequest,
    ReceiptRead,
    ReceiptUploadRequest,
    SpendingPlanRead,
    SpendingPlanUpsert,
    TransactionCreate,
    TransactionRead,
    TransactionUpdate,
)
from app.services.auth_service import require_auth_context
from app.services.income_service import IncomeService
from app.services.spending_plan_service import SpendingPlanService

router = APIRouter(prefix="/api/spending-plan", tags=["spending-plan"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


def _build_service(db: Session) -> SpendingPlanService:
    return SpendingPlanService(
        SpendingPlanRepository(db),
        IncomeService(IncomeRepository(db)),
    )


@router.post("/plans", response_model=SpendingPlanRead, status_code=status.HTTP_201_CREATED)
def upsert_spending_plan(
    payload: SpendingPlanUpsert, auth: CurrentAuth, db: DbSession
) -> SpendingPlanRead:
    """Create (with preset categories) or update a monthly spending plan."""
    return _build_service(db).upsert_plan(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/plans/{month_year}", response_model=SpendingPlanRead)
def get_spending_plan(month_year: str, auth: CurrentAuth, db: DbSession) -> SpendingPlanRead:
    """Fetch the authenticated user's spending plan for YYYY-MM."""
    return _build_service(db).get_plan(auth.actor_user_id, auth.actor_user_id, month_year)


@router.post("/categories", response_model=BudgetCategoryRead, status_code=status.HTTP_201_CREATED)
def create_category(
    payload: BudgetCategoryCreate, auth: CurrentAuth, db: DbSession
) -> BudgetCategoryRead:
    """Add a custom category to a spending plan."""
    return _build_service(db).add_category(auth.actor_user_id, auth.actor_user_id, payload)


@router.patch("/categories/{category_id}", response_model=BudgetCategoryRead)
def update_category(
    category_id: str, payload: BudgetCategoryUpdate, auth: CurrentAuth, db: DbSession
) -> BudgetCategoryRead:
    """Rename, reallocate, reparent, reorder, or archive a category."""
    return _build_service(db).update_category(
        auth.actor_user_id, auth.actor_user_id, category_id, payload
    )


@router.delete("/categories/{category_id}", response_model=CategoryDeleteResult)
def delete_category(category_id: str, auth: CurrentAuth, db: DbSession) -> CategoryDeleteResult:
    """Delete an unused category or soft-archive a category with existing transactions."""
    return _build_service(db).remove_category(auth.actor_user_id, auth.actor_user_id, category_id)


@router.post("/transactions", response_model=TransactionRead, status_code=status.HTTP_201_CREATED)
def create_transaction(
    payload: TransactionCreate, auth: CurrentAuth, db: DbSession
) -> TransactionRead:
    """Record a ledger transaction."""
    return _build_service(db).create_transaction(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/transactions", response_model=list[TransactionRead])
def list_transactions(
    auth: CurrentAuth,
    db: DbSession,
    start_date: Annotated[date | None, Query()] = None,
    end_date: Annotated[date | None, Query()] = None,
) -> list[TransactionRead]:
    """List transactions belonging to the authenticated user."""
    return _build_service(db).list_transactions(
        auth.actor_user_id, auth.actor_user_id, start_date=start_date, end_date=end_date
    )


@router.get("/transactions/duplicates", response_model=list[TransactionRead])
def find_duplicate_transactions(
    auth: CurrentAuth,
    db: DbSession,
    tx_date: Annotated[date, Query(alias="date")],
    amount: Annotated[Decimal, Query(gt=0)],
    merchant: Annotated[str, Query(min_length=1)],
) -> list[TransactionRead]:
    """Check whether transactions with the same merchant, date, and amount already exist."""
    return _build_service(db).find_duplicate_transactions(
        auth.actor_user_id,
        auth.actor_user_id,
        tx_date=tx_date,
        amount=amount,
        merchant=merchant,
    )


@router.patch("/transactions/{transaction_id}", response_model=TransactionRead)
def update_transaction(
    transaction_id: str, payload: TransactionUpdate, auth: CurrentAuth, db: DbSession
) -> TransactionRead:
    """Update an existing ledger transaction."""
    return _build_service(db).update_transaction(
        auth.actor_user_id, auth.actor_user_id, transaction_id, payload
    )


@router.delete("/transactions/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(transaction_id: str, auth: CurrentAuth, db: DbSession) -> None:
    """Completely delete a ledger transaction."""
    _build_service(db).delete_transaction(auth.actor_user_id, auth.actor_user_id, transaction_id)


@router.post("/receipts/extract", response_model=ReceiptRead, status_code=status.HTTP_201_CREATED)
def extract_receipt(
    payload: ReceiptUploadRequest, auth: CurrentAuth, db: DbSession
) -> ReceiptRead:
    """Extract a receipt via the configured AI adapter and store as pending_confirmation."""
    return _build_service(db).extract_receipt(auth.actor_user_id, auth.actor_user_id, payload)


@router.post(
    "/receipts/{receipt_id}/confirm",
    response_model=TransactionRead,
    status_code=status.HTTP_201_CREATED,
)
def confirm_receipt(
    receipt_id: str, payload: ReceiptConfirmRequest, auth: CurrentAuth, db: DbSession
) -> TransactionRead:
    """Confirm a pending receipt and commit it to the user's transaction ledger."""
    return _build_service(db).confirm_receipt(
        auth.actor_user_id, auth.actor_user_id, receipt_id, payload
    )
