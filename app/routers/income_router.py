"""
Purpose: Expose thin HTTP endpoints for income sources, paychecks, gig jobs, shortfalls, and cash flow.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_income_router.py
Invariants: All endpoints require authenticated AuthContext and delegate business math to IncomeService.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.income_repository import IncomeRepository
from app.schemas.auth import AuthContext
from app.schemas.income import (
    GigJobCreate,
    GigJobRead,
    GigJobUpdate,
    IncomeSourceCreate,
    IncomeSourceRead,
    IncomeSourceUpdate,
    MonthlyCashFlowSummary,
    PaycheckCreate,
    PaycheckRead,
    PaycheckUpdate,
    ShortfallForecastRequest,
    ShortfallForecastResponse,
)
from app.services.auth_service import require_auth_context
from app.services.income_service import IncomeService

router = APIRouter(prefix="/api/income", tags=["income"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


@router.post("/sources", response_model=IncomeSourceRead, status_code=status.HTTP_201_CREATED)
def create_income_source(
    payload: IncomeSourceCreate, auth: CurrentAuth, db: DbSession
) -> IncomeSourceRead:
    """Create a new income source for the authenticated user."""
    svc = IncomeService(IncomeRepository(db))
    return svc.create_source(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/sources", response_model=list[IncomeSourceRead])
def list_income_sources(auth: CurrentAuth, db: DbSession) -> list[IncomeSourceRead]:
    """List all income sources belonging to the authenticated user."""
    svc = IncomeService(IncomeRepository(db))
    return svc.list_sources(auth.actor_user_id, auth.actor_user_id)


@router.patch("/sources/{source_id}", response_model=IncomeSourceRead)
def update_income_source(
    source_id: str, payload: IncomeSourceUpdate, auth: CurrentAuth, db: DbSession
) -> IncomeSourceRead:
    """Update an income source belonging to the authenticated user."""
    svc = IncomeService(IncomeRepository(db))
    return svc.update_source(auth.actor_user_id, auth.actor_user_id, source_id, payload)


@router.delete("/sources/{source_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_income_source(source_id: str, auth: CurrentAuth, db: DbSession) -> None:
    """Delete an income source belonging to the authenticated user."""
    svc = IncomeService(IncomeRepository(db))
    svc.delete_source(auth.actor_user_id, auth.actor_user_id, source_id)


@router.post("/paychecks", response_model=PaycheckRead, status_code=status.HTTP_201_CREATED)
def record_paycheck(payload: PaycheckCreate, auth: CurrentAuth, db: DbSession) -> PaycheckRead:
    """Record a paycheck entry for one of the authenticated user's income sources."""
    svc = IncomeService(IncomeRepository(db))
    return svc.record_paycheck(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/paychecks", response_model=list[PaycheckRead])
def list_paychecks(
    auth: CurrentAuth,
    db: DbSession,
    month_year: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}$")] = None,
    start_date: Annotated[date | None, Query()] = None,
    end_date: Annotated[date | None, Query()] = None,
) -> list[PaycheckRead]:
    """List paycheck records belonging to the authenticated user (optionally filtered by YYYY-MM or date range)."""
    svc = IncomeService(IncomeRepository(db))
    return svc.list_paychecks(
        auth.actor_user_id,
        auth.actor_user_id,
        month_year=month_year,
        start_date=start_date,
        end_date=end_date,
    )


@router.patch("/paychecks/{paycheck_id}", response_model=PaycheckRead)
def update_paycheck(
    paycheck_id: str, payload: PaycheckUpdate, auth: CurrentAuth, db: DbSession
) -> PaycheckRead:
    """Edit a paycheck record belonging to the authenticated user."""
    svc = IncomeService(IncomeRepository(db))
    return svc.update_paycheck(auth.actor_user_id, auth.actor_user_id, paycheck_id, payload)


@router.delete("/paychecks/{paycheck_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_paycheck(paycheck_id: str, auth: CurrentAuth, db: DbSession) -> None:
    """Completely delete a paycheck record belonging to the authenticated user."""
    svc = IncomeService(IncomeRepository(db))
    svc.delete_paycheck(auth.actor_user_id, auth.actor_user_id, paycheck_id)


@router.post("/gig-jobs", response_model=GigJobRead, status_code=status.HTTP_201_CREATED)
def record_gig_job(payload: GigJobCreate, auth: CurrentAuth, db: DbSession) -> GigJobRead:
    """Record a gig or bit-work entry normalized to base currency."""
    svc = IncomeService(IncomeRepository(db))
    return svc.record_gig_job(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/gig-jobs", response_model=list[GigJobRead])
def list_gig_jobs(
    auth: CurrentAuth,
    db: DbSession,
    month_year: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}$")] = None,
    start_date: Annotated[date | None, Query()] = None,
    end_date: Annotated[date | None, Query()] = None,
) -> list[GigJobRead]:
    """List gig/bit-work entries belonging to the authenticated user (optionally filtered by YYYY-MM or date range)."""
    svc = IncomeService(IncomeRepository(db))
    return svc.list_gig_jobs(
        auth.actor_user_id,
        auth.actor_user_id,
        month_year=month_year,
        start_date=start_date,
        end_date=end_date,
    )


@router.patch("/gig-jobs/{job_id}", response_model=GigJobRead)
def update_gig_job(
    job_id: str, payload: GigJobUpdate, auth: CurrentAuth, db: DbSession
) -> GigJobRead:
    """Edit a gig/bit-work entry belonging to the authenticated user."""
    svc = IncomeService(IncomeRepository(db))
    return svc.update_gig_job(auth.actor_user_id, auth.actor_user_id, job_id, payload)


@router.delete("/gig-jobs/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_gig_job(job_id: str, auth: CurrentAuth, db: DbSession) -> None:
    """Completely delete a gig/bit-work entry belonging to the authenticated user."""
    svc = IncomeService(IncomeRepository(db))
    svc.delete_gig_job(auth.actor_user_id, auth.actor_user_id, job_id)


@router.post("/shortfall-forecast", response_model=ShortfallForecastResponse)
def forecast_shortfall(
    payload: ShortfallForecastRequest, auth: CurrentAuth, db: DbSession
) -> ShortfallForecastResponse:
    """Forecast upcoming weekly/monthly take-home pay and shortfall risk from scheduled hours."""
    svc = IncomeService(IncomeRepository(db))
    return svc.forecast_shortfall(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/cash-flow", response_model=MonthlyCashFlowSummary)
def get_monthly_cash_flow(
    auth: CurrentAuth,
    db: DbSession,
    month_year: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}$")] = None,
) -> MonthlyCashFlowSummary:
    """Return the unified MonthlyCashFlowSummary for the requested (or current) month."""
    resolved_month = month_year or date.today().strftime("%Y-%m")
    svc = IncomeService(IncomeRepository(db))
    return svc.get_monthly_cash_flow(auth.actor_user_id, auth.actor_user_id, resolved_month)
