"""
Purpose: Tenant-scoped SQLAlchemy repository for recurring monthly payments.
Role: repository
Patterns: repository-pattern
Tests: tests/test_recurring_payment_service.py
Invariants: Every read/write explicitly filters by user_id for strict tenant isolation.
"""

from __future__ import annotations

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import RecurringPayment


class RecurringPaymentRepository:
    """Repository owning persistence for `recurring_payments`."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def create_payment(
        self,
        *,
        user_id: str,
        name: str,
        amount: Decimal,
        due_day: int,
        category_name: str,
        payment_method: str,
        payment_account_id: str | None,
        autopay: bool,
        is_active: bool,
        notes: str,
    ) -> RecurringPayment:
        """Persist a new recurring monthly payment scoped to user_id."""
        rec = RecurringPayment(
            user_id=user_id,
            name=name.strip(),
            amount=amount,
            due_day=due_day,
            category_name=category_name.strip(),
            payment_method=payment_method,
            payment_account_id=payment_account_id,
            autopay=autopay,
            is_active=is_active,
            notes=notes.strip(),
        )
        self._db.add(rec)
        self._db.commit()
        self._db.refresh(rec)
        return rec

    def list_payments(
        self, user_id: str, *, include_inactive: bool = True
    ) -> list[RecurringPayment]:
        """List recurring payments for user_id ordered by due_day then name."""
        stmt = select(RecurringPayment).where(RecurringPayment.user_id == user_id)
        if not include_inactive:
            stmt = stmt.where(RecurringPayment.is_active.is_(True))
        stmt = stmt.order_by(RecurringPayment.due_day.asc(), RecurringPayment.name.asc())
        return list(self._db.execute(stmt).scalars().all())

    def get_payment(self, user_id: str, payment_id: str) -> RecurringPayment | None:
        """Fetch a single recurring payment only if owned by user_id."""
        stmt = select(RecurringPayment).where(
            RecurringPayment.id == payment_id, RecurringPayment.user_id == user_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def save_payment(self, rec: RecurringPayment) -> RecurringPayment:
        """Commit mutations to an existing RecurringPayment."""
        self._db.commit()
        self._db.refresh(rec)
        return rec

    def delete_payment(self, rec: RecurringPayment) -> None:
        """Hard-delete a tenant-owned RecurringPayment."""
        self._db.delete(rec)
        self._db.commit()
