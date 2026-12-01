"""
Purpose: Tenant-scoped SQLAlchemy repository for user payment accounts, cards, and wallets.
Role: repository
Patterns: repository-pattern
Tests: tests/test_account_repository.py
Invariants: Every read/write filters explicitly by user_id to guarantee multi-tenant isolation.
"""

from __future__ import annotations

from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import PaymentAccount


class AccountRepository:
    """Repository owning persistence for the `payment_accounts` table."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def create_account(
        self,
        *,
        user_id: str,
        name: str,
        account_type: str,
        institution: str,
        last_four: str,
        current_balance: Decimal,
        credit_limit: Decimal | None,
        currency: str,
        notes: str,
    ) -> PaymentAccount:
        """Persist a new PaymentAccount scoped to user_id."""
        account = PaymentAccount(
            user_id=user_id,
            name=name.strip(),
            account_type=account_type,
            institution=institution.strip(),
            last_four=last_four.strip()[:4],
            current_balance=current_balance,
            credit_limit=credit_limit,
            currency=currency.upper(),
            is_active=True,
            notes=notes.strip(),
        )
        self._db.add(account)
        self._db.commit()
        self._db.refresh(account)
        return account

    def list_accounts(
        self, user_id: str, *, include_inactive: bool = False
    ) -> list[PaymentAccount]:
        """List payment accounts belonging strictly to user_id."""
        stmt = select(PaymentAccount).where(PaymentAccount.user_id == user_id)
        if not include_inactive:
            stmt = stmt.where(PaymentAccount.is_active.is_(True))
        stmt = stmt.order_by(PaymentAccount.is_active.desc(), PaymentAccount.name.asc())
        return list(self._db.execute(stmt).scalars().all())

    def get_account(self, user_id: str, account_id: str) -> PaymentAccount | None:
        """Fetch a single payment account only if owned by user_id."""
        stmt = select(PaymentAccount).where(
            PaymentAccount.id == account_id, PaymentAccount.user_id == user_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def save_account(self, account: PaymentAccount) -> PaymentAccount:
        """Commit mutations to an existing tenant-owned PaymentAccount."""
        self._db.add(account)
        self._db.commit()
        self._db.refresh(account)
        return account

    def delete_account(self, account: PaymentAccount) -> None:
        """Delete a tenant-owned PaymentAccount (linked transactions keep SET NULL)."""
        self._db.delete(account)
        self._db.commit()

    def find_unlinked_debt_account_by_name(
        self, user_id: str, name: str, linked_account_ids: set[str]
    ) -> PaymentAccount | None:
        """Find a debt-bearing PaymentAccount matching name not yet linked to another debt."""
        normalized = name.strip().lower()
        if not normalized:
            return None
        stmt = select(PaymentAccount).where(
            PaymentAccount.user_id == user_id,
            PaymentAccount.account_type.in_(("credit_card", "line_of_credit")),
            func.lower(func.trim(PaymentAccount.name)) == normalized,
        )
        for acc in self._db.execute(stmt).scalars().all():
            if acc.id not in linked_account_ids:
                return acc
        return None
