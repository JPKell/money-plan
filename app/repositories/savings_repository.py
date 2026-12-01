"""
Purpose: Tenant-scoped SQLAlchemy repository for savings goals and contribution records.
Role: repository
Patterns: repository-pattern
Tests: tests/test_savings_repository.py
Invariants: All savings goal and contribution queries filter explicitly by user_id.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import SavingsContribution, SavingsGoal


class SavingsRepository:
    """Repository owning persistence for `savings_goals` and `savings_contributions`."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def create_goal(
        self,
        *,
        user_id: str,
        name: str,
        goal_type: str,
        target_amount: Decimal,
        current_amount: Decimal,
        target_date: date | None,
        priority_order: int,
        linked_category_id: str | None,
    ) -> SavingsGoal:
        """Persist a new savings goal scoped to user_id."""
        goal = SavingsGoal(
            user_id=user_id,
            linked_category_id=linked_category_id,
            name=name.strip(),
            goal_type=goal_type,
            target_amount=target_amount,
            current_amount=current_amount,
            target_date=target_date,
            priority_order=priority_order,
            status="completed" if current_amount >= target_amount else "active",
        )
        self._db.add(goal)
        self._db.commit()
        self._db.refresh(goal)
        return goal

    def list_goals(self, user_id: str) -> list[SavingsGoal]:
        """List savings goals belonging to user_id ordered by priority_order."""
        stmt = (
            select(SavingsGoal)
            .where(SavingsGoal.user_id == user_id)
            .order_by(SavingsGoal.priority_order.asc(), SavingsGoal.created_at.asc())
        )
        return list(self._db.execute(stmt).scalars().all())

    def get_goal(self, user_id: str, goal_id: str) -> SavingsGoal | None:
        """Fetch a savings goal only if owned by user_id."""
        stmt = select(SavingsGoal).where(
            SavingsGoal.id == goal_id, SavingsGoal.user_id == user_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def save_goal(self, goal: SavingsGoal) -> SavingsGoal:
        """Commit mutations to an existing SavingsGoal."""
        self._db.commit()
        self._db.refresh(goal)
        return goal

    def delete_goal(self, goal: SavingsGoal) -> None:
        """Hard-delete a tenant-owned SavingsGoal."""
        self._db.delete(goal)
        self._db.commit()

    def record_contribution(
        self,
        *,
        user_id: str,
        goal: SavingsGoal,
        amount: Decimal,
        contributed_at: date,
        transaction_id: str | None,
        notes: str,
        new_current_amount: Decimal,
    ) -> SavingsContribution:
        """Persist a deposit/withdrawal contribution and update goal current_amount atomically."""
        contrib = SavingsContribution(
            user_id=user_id,
            goal_id=goal.id,
            transaction_id=transaction_id,
            contributed_at=contributed_at,
            amount=amount,
            notes=notes,
        )
        goal.current_amount = new_current_amount
        goal.status = "completed" if goal.current_amount >= goal.target_amount else "active"
        self._db.add(contrib)
        self._db.commit()
        self._db.refresh(contrib)
        self._db.refresh(goal)
        return contrib

    def list_contributions(self, user_id: str, goal_id: str) -> list[SavingsContribution]:
        """List contribution records for a tenant-owned savings goal."""
        stmt = (
            select(SavingsContribution)
            .where(
                SavingsContribution.user_id == user_id,
                SavingsContribution.goal_id == goal_id,
            )
            .order_by(SavingsContribution.contributed_at.desc())
        )
        return list(self._db.execute(stmt).scalars().all())
