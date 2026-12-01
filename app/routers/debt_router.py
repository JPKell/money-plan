"""
Purpose: Expose thin HTTP endpoints for unsecured debts, updates, payments, solvency, rollover amortization, and PRG export.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_debt_router.py
Invariants: All endpoints require AuthContext and delegate financial computation to DebtService.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.debt_repository import DebtRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.schemas.auth import AuthContext
from app.schemas.pressure_relief import (
    AmortizationSchedule,
    DebtCreate,
    DebtInterestCreate,
    DebtInterestRead,
    DebtPaymentCreate,
    DebtPaymentRead,
    DebtRead,
    DebtUpdate,
    PrgExportResponse,
    RolloverStrategy,
    SolvencySummary,
    TargetDateRequest,
    TargetDateSolution,
    WhatIfDeltaRequest,
    WhatIfDeltaResult,
)
from app.schemas.spending_plan import TransactionRead
from app.services.auth_service import require_auth_context
from app.services.debt_service import DebtService
from app.services.income_service import IncomeService

router = APIRouter(prefix="/api/pressure-relief", tags=["pressure-relief"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


def _build_service(db: Session) -> DebtService:
    return DebtService(
        DebtRepository(db),
        IncomeService(IncomeRepository(db)),
        SpendingPlanRepository(db),
    )


@router.post("/debts", response_model=DebtRead, status_code=status.HTTP_201_CREATED)
def create_debt(payload: DebtCreate, auth: CurrentAuth, db: DbSession) -> DebtRead:
    """Create a new unsecured debt obligation."""
    return _build_service(db).create_debt(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/debts", response_model=list[DebtRead])
def list_debts(
    auth: CurrentAuth,
    db: DbSession,
    include_closed: Annotated[bool, Query()] = False,
) -> list[DebtRead]:
    """List unsecured debts owned by the authenticated user."""
    return _build_service(db).list_debts(
        auth.actor_user_id, auth.actor_user_id, include_closed=include_closed
    )


@router.get("/debts/transactions", response_model=list[TransactionRead])
def list_debt_transactions(
    auth: CurrentAuth,
    db: DbSession,
    debt_id: Annotated[str | None, Query()] = None,
    start_date: Annotated[date | None, Query()] = None,
    end_date: Annotated[date | None, Query()] = None,
) -> list[TransactionRead]:
    """List all debt-related transactions (payments, charges, interest) for the authenticated user."""
    return _build_service(db).list_debt_transactions(
        auth.actor_user_id,
        auth.actor_user_id,
        debt_id=debt_id,
        start_date=start_date,
        end_date=end_date,
    )


@router.patch("/debts/{debt_id}", response_model=DebtRead)
def update_debt(
    debt_id: str, payload: DebtUpdate, auth: CurrentAuth, db: DbSession
) -> DebtRead:
    """Update balance, APR, payments, or status of an existing unsecured debt."""
    return _build_service(db).update_debt(auth.actor_user_id, auth.actor_user_id, debt_id, payload)


@router.delete("/debts/{debt_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_debt(debt_id: str, auth: CurrentAuth, db: DbSession) -> Response:
    """Delete a debt owned by the authenticated user."""
    _build_service(db).delete_debt(auth.actor_user_id, auth.actor_user_id, debt_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/debts/{debt_id}/payments",
    response_model=DebtPaymentRead,
    status_code=status.HTTP_201_CREATED,
)
def record_debt_payment(
    debt_id: str, payload: DebtPaymentCreate, auth: CurrentAuth, db: DbSession
) -> DebtPaymentRead:
    """Record a payment against an unsecured debt, updating its balance and transaction ledger."""
    return _build_service(db).record_payment(
        auth.actor_user_id, auth.actor_user_id, debt_id, payload
    )


@router.post(
    "/debts/{debt_id}/interest",
    response_model=DebtInterestRead,
    status_code=status.HTTP_201_CREATED,
)
def add_debt_interest(
    debt_id: str, payload: DebtInterestCreate, auth: CurrentAuth, db: DbSession
) -> DebtInterestRead:
    """Add an interest charge to an unsecured debt (auto-computed from APR when amount is omitted)."""
    return _build_service(db).add_interest(
        auth.actor_user_id, auth.actor_user_id, debt_id, payload
    )


@router.get("/solvency", response_model=SolvencySummary)
def get_solvency(
    auth: CurrentAuth,
    db: DbSession,
    month_year: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}$")] = None,
    income_override: Annotated[Decimal | None, Query(ge=Decimal("0"))] = None,
    essentials_override: Annotated[Decimal | None, Query(ge=Decimal("0"))] = None,
) -> SolvencySummary:
    """Evaluate monthly solvency margin and debt-to-income ratio."""
    resolved = month_year or date.today().strftime("%Y-%m")
    return _build_service(db).compute_solvency(
        auth.actor_user_id,
        auth.actor_user_id,
        resolved,
        income_override=income_override,
        essentials_override=essentials_override,
    )


@router.get("/amortization", response_model=AmortizationSchedule)
def simulate_amortization(
    auth: CurrentAuth,
    db: DbSession,
    strategy: Annotated[RolloverStrategy, Query()] = "avalanche",
    monthly_budget: Annotated[Decimal | None, Query(gt=Decimal("0"))] = None,
    debt_id: Annotated[str | None, Query()] = None,
) -> AmortizationSchedule:
    """Simulate single-account or multi-debt rollover amortization."""
    return _build_service(db).simulate_portfolio(
        auth.actor_user_id,
        auth.actor_user_id,
        strategy=strategy,
        monthly_budget=monthly_budget,
        debt_id=debt_id,
    )


@router.post("/target-date", response_model=TargetDateSolution)
def solve_target_date(
    payload: TargetDateRequest, auth: CurrentAuth, db: DbSession
) -> TargetDateSolution:
    """Solve required monthly payment to become debt-free by target_date."""
    return _build_service(db).solve_target_date(auth.actor_user_id, auth.actor_user_id, payload)


@router.post("/what-if", response_model=WhatIfDeltaResult)
def simulate_what_if(
    payload: WhatIfDeltaRequest, auth: CurrentAuth, db: DbSession
) -> WhatIfDeltaResult:
    """Simulate hypothetical extra payment (+ΔPMT) or new charge (+ΔP) impacts."""
    return _build_service(db).simulate_what_if(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/prg-export", response_model=PrgExportResponse)
def export_prg(
    auth: CurrentAuth,
    db: DbSession,
    month_year: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}$")] = None,
) -> PrgExportResponse:
    """Export a read-only Markdown Pressure Relief Group summary."""
    resolved = month_year or date.today().strftime("%Y-%m")
    return _build_service(db).export_prg_summary(auth.actor_user_id, auth.actor_user_id, resolved)
