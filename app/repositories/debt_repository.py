"""
Purpose: Tenant-scoped SQLAlchemy repository for unsecured debts.
Role: repository
Patterns: repository-pattern
Tests: tests/test_debt_repository.py
Invariants: Every debt query filters explicitly by user_id.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Debt


class DebtRepository:
    """Repository owning persistence for the `debts` table."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def create_debt(
        self,
        *,
        user_id: str,
        creditor_name: str,
        debt_type: str,
        balance: Decimal,
        apr: Decimal,
        min_payment: Decimal,
        planned_payment: Decimal,
        target_payoff_date: date | None,
        payment_account_id: str | None = None,
    ) -> Debt:
        """Persist a new unsecured debt obligation for user_id."""
        status = "paid_off" if balance <= Decimal("0.00") else "active"
        debt = Debt(
            user_id=user_id,
            payment_account_id=payment_account_id,
            creditor_name=creditor_name.strip(),
            debt_type=debt_type,
            balance=balance,
            apr=apr,
            min_payment=min_payment,
            planned_payment=planned_payment,
            target_payoff_date=target_payoff_date,
            status=status,
        )
        self._db.add(debt)
        self._db.commit()
        self._db.refresh(debt)
        return debt

    def get_debt_by_account_id(self, user_id: str, payment_account_id: str) -> Debt | None:
        """Fetch a user's debt linked to payment_account_id, if any."""
        stmt = select(Debt).where(
            Debt.user_id == user_id, Debt.payment_account_id == payment_account_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def find_unlinked_debt_by_name(self, user_id: str, name: str) -> Debt | None:
        """Find an unlinked debt matching name (case-insensitive) for reconciliation."""
        normalized = name.strip().lower()
        if not normalized:
            return None
        stmt = select(Debt).where(
            Debt.user_id == user_id,
            Debt.payment_account_id.is_(None),
            func.lower(func.trim(Debt.creditor_name)) == normalized,
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def list_debt_account_links(self, user_id: str) -> dict[str, str]:
        """Return a mapping of payment_account_id -> debt_id for all linked debts of user_id."""
        stmt = select(Debt.payment_account_id, Debt.id).where(
            Debt.user_id == user_id, Debt.payment_account_id.is_not(None)
        )
        return {row[0]: row[1] for row in self._db.execute(stmt).all() if row[0] is not None}

    def list_debts(self, user_id: str, *, active_only: bool = True) -> list[Debt]:
        """List debts owned by user_id."""
        stmt = select(Debt).where(Debt.user_id == user_id)
        if active_only:
            stmt = stmt.where(Debt.status == "active")
        stmt = stmt.order_by(Debt.status.asc(), Debt.apr.desc(), Debt.balance.asc())
        return list(self._db.execute(stmt).scalars().all())

    def get_debt(self, user_id: str, debt_id: str) -> Debt | None:
        """Fetch a single debt only if owned by user_id."""
        stmt = select(Debt).where(Debt.id == debt_id, Debt.user_id == user_id)
        return self._db.execute(stmt).scalar_one_or_none()

    def update_debt(self, debt: Debt) -> Debt:
        """Commit updates to an existing tenant-owned debt record."""
        self._db.add(debt)
        self._db.commit()
        self._db.refresh(debt)
        return debt

    def delete_debt(self, debt: Debt) -> None:
        """Permanently delete a tenant-owned debt record."""
        self._db.delete(debt)
        self._db.commit()
