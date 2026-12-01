"""
Purpose: Orchestrate savings goals, contributions, progress tracking, and Spending Plan surplus allocation.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_savings_service.py
Invariants: Tenant-scoped; surplus splits sum to <= 100% and never double-count available cash flow.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.models import SavingsGoal
from app.repositories.savings_repository import SavingsRepository
from app.schemas.savings_investments import (
    SavingsContributionCreate,
    SavingsContributionRead,
    SavingsGoalCreate,
    SavingsGoalRead,
    SavingsGoalUpdate,
    SurplusAllocationPlan,
    SurplusAllocationRequest,
)
from app.services.spending_plan_service import SpendingPlanService
from app.utils.errors import AuthorizationError, NotFoundError, ValidationError
from app.utils.income_math import quantize_money
from app.utils.investment_math import compute_required_monthly_savings, partition_surplus


class SavingsService:
    """Service layer for savings targets, contributions, and Spending Plan surplus partitioning."""

    def __init__(self, repo: SavingsRepository, plan_service: SpendingPlanService) -> None:
        self._repo = repo
        self._plans = plan_service

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's savings goals.")

    @staticmethod
    def _hydrate_goal(goal: SavingsGoal, *, as_of: date | None = None) -> SavingsGoalRead:
        pct, remaining, req_monthly = compute_required_monthly_savings(
            target_amount=goal.target_amount,
            current_amount=goal.current_amount,
            target_date=goal.target_date,
            as_of=as_of,
        )
        return SavingsGoalRead(
            id=goal.id,
            user_id=goal.user_id,
            linked_category_id=goal.linked_category_id,
            name=goal.name,
            goal_type=goal.goal_type,  # type: ignore[arg-type]
            target_amount=quantize_money(goal.target_amount),
            current_amount=quantize_money(goal.current_amount),
            target_date=goal.target_date,
            priority_order=goal.priority_order,
            status=goal.status,  # type: ignore[arg-type]
            percent_funded=pct,
            remaining_amount=remaining,
            required_monthly_savings=req_monthly,
            created_at=goal.created_at,
        )

    def create_goal(
        self, actor_user_id: str, target_user_id: str, payload: SavingsGoalCreate
    ) -> SavingsGoalRead:
        """Create a new savings goal (Prudent Reserve, sinking fund, or custom)."""
        self._enforce_tenant(actor_user_id, target_user_id)
        goal = self._repo.create_goal(
            user_id=target_user_id,
            name=payload.name,
            goal_type=payload.goal_type,
            target_amount=quantize_money(payload.target_amount),
            current_amount=quantize_money(payload.current_amount),
            target_date=payload.target_date,
            priority_order=payload.priority_order,
            linked_category_id=payload.linked_category_id,
        )
        return self._hydrate_goal(goal)

    def list_goals(
        self, actor_user_id: str, target_user_id: str, *, as_of: date | None = None
    ) -> list[SavingsGoalRead]:
        """List all savings goals with computed progress and required monthly savings rates."""
        self._enforce_tenant(actor_user_id, target_user_id)
        return [self._hydrate_goal(g, as_of=as_of) for g in self._repo.list_goals(target_user_id)]

    def update_goal(
        self,
        actor_user_id: str,
        target_user_id: str,
        goal_id: str,
        payload: SavingsGoalUpdate,
    ) -> SavingsGoalRead:
        """Update properties of a tenant-owned savings goal."""
        self._enforce_tenant(actor_user_id, target_user_id)
        goal = self._repo.get_goal(target_user_id, goal_id)
        if goal is None:
            raise NotFoundError("Savings goal not found.", code="SAVINGS_GOAL_NOT_FOUND")
        fields_set = payload.model_fields_set
        if payload.name is not None:
            goal.name = payload.name.strip()
        if payload.goal_type is not None:
            goal.goal_type = payload.goal_type
        if payload.target_amount is not None:
            goal.target_amount = quantize_money(payload.target_amount)
        if payload.current_amount is not None:
            goal.current_amount = quantize_money(payload.current_amount)
        if "target_date" in fields_set:
            goal.target_date = payload.target_date
        if payload.priority_order is not None:
            goal.priority_order = payload.priority_order
        if payload.status is not None:
            goal.status = payload.status
        else:
            goal.status = "completed" if goal.current_amount >= goal.target_amount else "active"
        return self._hydrate_goal(self._repo.save_goal(goal))

    def delete_goal(self, actor_user_id: str, target_user_id: str, goal_id: str) -> None:
        """Completely delete a tenant-owned savings goal."""
        self._enforce_tenant(actor_user_id, target_user_id)
        goal = self._repo.get_goal(target_user_id, goal_id)
        if goal is None:
            raise NotFoundError("Savings goal not found.", code="SAVINGS_GOAL_NOT_FOUND")
        self._repo.delete_goal(goal)

    def record_contribution(
        self,
        actor_user_id: str,
        target_user_id: str,
        goal_id: str,
        payload: SavingsContributionCreate,
    ) -> SavingsContributionRead:
        """Record a deposit or withdrawal against a savings goal, preventing negative balances."""
        self._enforce_tenant(actor_user_id, target_user_id)
        goal = self._repo.get_goal(target_user_id, goal_id)
        if goal is None:
            raise NotFoundError("Savings goal not found.", code="SAVINGS_GOAL_NOT_FOUND")
        new_amount = quantize_money(goal.current_amount + payload.amount)
        if new_amount < Decimal("0.00"):
            raise ValidationError(
                "Withdrawal cannot reduce savings goal balance below 0.00.",
                code="NEGATIVE_GOAL_BALANCE",
            )
        contrib = self._repo.record_contribution(
            user_id=target_user_id,
            goal=goal,
            amount=quantize_money(payload.amount),
            contributed_at=payload.contributed_at,
            transaction_id=payload.transaction_id,
            notes=payload.notes,
            new_current_amount=new_amount,
        )
        return SavingsContributionRead.model_validate(contrib)

    def allocate_surplus(
        self, actor_user_id: str, target_user_id: str, payload: SurplusAllocationRequest
    ) -> SurplusAllocationPlan:
        """Partition Spending Plan unallocated surplus across savings goals, investments, and debt."""
        self._enforce_tenant(actor_user_id, target_user_id)
        total_pct = payload.savings_pct + payload.investment_pct + payload.extra_debt_pct
        if total_pct > Decimal("100"):
            raise ValidationError(
                "Surplus allocation percentages cannot exceed 100%.",
                code="SURPLUS_SPLIT_EXCEEDS_100",
            )
        plan = self._plans.get_plan(actor_user_id, target_user_id, payload.month_year)
        available = max(Decimal("0.00"), plan.unallocated_surplus)
        to_savings, to_invest, to_debt, remainder = partition_surplus(
            available,
            savings_pct=payload.savings_pct,
            investment_pct=payload.investment_pct,
            extra_debt_pct=payload.extra_debt_pct,
        )

        # Waterfall savings pool across active goals by priority_order without exceeding remaining targets
        goals = self._repo.list_goals(target_user_id)
        pool = to_savings
        allocations: list[dict[str, str]] = []
        for g in goals:
            if pool <= Decimal("0.00"):
                break
            needed = quantize_money(max(Decimal("0.00"), g.target_amount - g.current_amount))
            if needed <= Decimal("0.00"):
                continue
            grant = min(pool, needed)
            pool = quantize_money(pool - grant)
            allocations.append({"goal_id": g.id, "goal_name": g.name, "amount": str(grant)})

        return SurplusAllocationPlan(
            month_year=payload.month_year,
            available_surplus=quantize_money(available),
            to_savings_goals=to_savings,
            to_investments=to_invest,
            to_extra_debt_payment=to_debt,
            unassigned_remainder=quantize_money(remainder + pool),
            goal_allocations=allocations,
        )
