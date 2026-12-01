"""
Purpose: Expose thin HTTP endpoints for savings goals, surplus allocation, investments, and net worth.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_wealth_router.py
Invariants: All endpoints require AuthContext and delegate calculations to SavingsService/InvestmentService.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.debt_repository import DebtRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.investment_repository import InvestmentRepository
from app.repositories.savings_repository import SavingsRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.schemas.auth import AuthContext
from app.schemas.savings_investments import (
    GrowthProjection,
    InvestmentHoldingCreate,
    InvestmentHoldingRead,
    InvestmentHoldingUpdate,
    InvestmentSnapshotCreate,
    InvestmentSnapshotRead,
    NetWorthSnapshot,
    SavingsContributionCreate,
    SavingsContributionRead,
    SavingsGoalCreate,
    SavingsGoalRead,
    SavingsGoalUpdate,
    SurplusAllocationPlan,
    SurplusAllocationRequest,
)
from app.services.auth_service import require_auth_context
from app.services.income_service import IncomeService
from app.services.investment_service import InvestmentService
from app.services.savings_service import SavingsService
from app.services.spending_plan_service import SpendingPlanService

router = APIRouter(prefix="/api/wealth", tags=["wealth"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


def _savings_service(db: Session) -> SavingsService:
    plan_svc = SpendingPlanService(
        SpendingPlanRepository(db), IncomeService(IncomeRepository(db))
    )
    return SavingsService(SavingsRepository(db), plan_svc)


def _investment_service(db: Session) -> InvestmentService:
    return InvestmentService(
        InvestmentRepository(db), SavingsRepository(db), DebtRepository(db)
    )


@router.post("/savings-goals", response_model=SavingsGoalRead, status_code=status.HTTP_201_CREATED)
def create_savings_goal(
    payload: SavingsGoalCreate, auth: CurrentAuth, db: DbSession
) -> SavingsGoalRead:
    """Create a savings goal (Prudent Reserve, sinking fund, or custom)."""
    return _savings_service(db).create_goal(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/savings-goals", response_model=list[SavingsGoalRead])
def list_savings_goals(auth: CurrentAuth, db: DbSession) -> list[SavingsGoalRead]:
    """List savings goals with progress and required monthly contribution rates."""
    return _savings_service(db).list_goals(auth.actor_user_id, auth.actor_user_id)


@router.patch("/savings-goals/{goal_id}", response_model=SavingsGoalRead)
def update_savings_goal(
    goal_id: str, payload: SavingsGoalUpdate, auth: CurrentAuth, db: DbSession
) -> SavingsGoalRead:
    """Update a savings goal belonging to the authenticated user."""
    return _savings_service(db).update_goal(auth.actor_user_id, auth.actor_user_id, goal_id, payload)


@router.delete("/savings-goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_savings_goal(goal_id: str, auth: CurrentAuth, db: DbSession) -> None:
    """Completely delete a savings goal belonging to the authenticated user."""
    _savings_service(db).delete_goal(auth.actor_user_id, auth.actor_user_id, goal_id)


@router.post(
    "/savings-goals/{goal_id}/contributions",
    response_model=SavingsContributionRead,
    status_code=status.HTTP_201_CREATED,
)
def record_savings_contribution(
    goal_id: str, payload: SavingsContributionCreate, auth: CurrentAuth, db: DbSession
) -> SavingsContributionRead:
    """Record a deposit or withdrawal toward a savings goal."""
    return _savings_service(db).record_contribution(
        auth.actor_user_id, auth.actor_user_id, goal_id, payload
    )


@router.post("/surplus-allocation", response_model=SurplusAllocationPlan)
def allocate_surplus(
    payload: SurplusAllocationRequest, auth: CurrentAuth, db: DbSession
) -> SurplusAllocationPlan:
    """Partition Spending Plan unallocated surplus across savings, investments, and extra debt."""
    return _savings_service(db).allocate_surplus(auth.actor_user_id, auth.actor_user_id, payload)


@router.post(
    "/investments", response_model=InvestmentHoldingRead, status_code=status.HTTP_201_CREATED
)
def create_investment(
    payload: InvestmentHoldingCreate, auth: CurrentAuth, db: DbSession
) -> InvestmentHoldingRead:
    """Register an investment holding."""
    return _investment_service(db).create_holding(auth.actor_user_id, auth.actor_user_id, payload)


@router.get("/investments", response_model=list[InvestmentHoldingRead])
def list_investments(auth: CurrentAuth, db: DbSession) -> list[InvestmentHoldingRead]:
    """List investment holdings owned by the authenticated user."""
    return _investment_service(db).list_holdings(auth.actor_user_id, auth.actor_user_id)


@router.patch("/investments/{holding_id}", response_model=InvestmentHoldingRead)
def update_investment(
    holding_id: str, payload: InvestmentHoldingUpdate, auth: CurrentAuth, db: DbSession
) -> InvestmentHoldingRead:
    """Update an investment holding owned by the authenticated user."""
    return _investment_service(db).update_holding(
        auth.actor_user_id, auth.actor_user_id, holding_id, payload
    )


@router.delete("/investments/{holding_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_investment(holding_id: str, auth: CurrentAuth, db: DbSession) -> None:
    """Completely delete an investment holding owned by the authenticated user."""
    _investment_service(db).delete_holding(auth.actor_user_id, auth.actor_user_id, holding_id)


@router.post(
    "/investments/{holding_id}/snapshots",
    response_model=InvestmentSnapshotRead,
    status_code=status.HTTP_201_CREATED,
)
def record_investment_snapshot(
    holding_id: str, payload: InvestmentSnapshotCreate, auth: CurrentAuth, db: DbSession
) -> InvestmentSnapshotRead:
    """Record a valuation checkpoint for an investment holding."""
    return _investment_service(db).record_snapshot(
        auth.actor_user_id, auth.actor_user_id, holding_id, payload
    )


@router.get("/investments/forecast", response_model=GrowthProjection)
def forecast_investment_growth(
    auth: CurrentAuth,
    db: DbSession,
    years: Annotated[int, Query(ge=1, le=50)] = 10,
) -> GrowthProjection:
    """Forecast compound portfolio growth and asset-class allocation over N years."""
    return _investment_service(db).forecast_growth(
        auth.actor_user_id, auth.actor_user_id, years=years
    )


@router.get("/net-worth", response_model=NetWorthSnapshot)
def get_net_worth(auth: CurrentAuth, db: DbSession) -> NetWorthSnapshot:
    """Compute unified net worth across savings, investments, and unsecured debts."""
    return _investment_service(db).get_net_worth(auth.actor_user_id, auth.actor_user_id)
