"""
Purpose: Tenant-scoped SQLAlchemy repository for investment holdings and valuation snapshots.
Role: repository
Patterns: repository-pattern
Tests: tests/test_investment_repository.py
Invariants: All holding and snapshot queries filter explicitly by user_id.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import InvestmentHolding, InvestmentSnapshot


class InvestmentRepository:
    """Repository owning persistence for `investment_holdings` and `investment_snapshots`."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def create_holding(
        self,
        *,
        user_id: str,
        account_name: str,
        asset_class: str,
        ticker_or_label: str,
        current_value: Decimal,
        expected_annual_return_pct: Decimal,
        monthly_contribution: Decimal,
        currency: str,
        compounding_frequency: str,
        linked_category_id: str | None,
    ) -> InvestmentHolding:
        """Persist a new investment holding scoped to user_id."""
        holding = InvestmentHolding(
            user_id=user_id,
            linked_category_id=linked_category_id,
            account_name=account_name.strip(),
            asset_class=asset_class,
            ticker_or_label=ticker_or_label.strip(),
            current_value=current_value,
            expected_annual_return_pct=expected_annual_return_pct,
            monthly_contribution=monthly_contribution,
            currency=currency.upper(),
            compounding_frequency=compounding_frequency,
        )
        self._db.add(holding)
        self._db.commit()
        self._db.refresh(holding)
        return holding

    def list_holdings(self, user_id: str) -> list[InvestmentHolding]:
        """List investment holdings belonging to user_id."""
        stmt = (
            select(InvestmentHolding)
            .where(InvestmentHolding.user_id == user_id)
            .order_by(InvestmentHolding.current_value.desc(), InvestmentHolding.account_name.asc())
        )
        return list(self._db.execute(stmt).scalars().all())

    def get_holding(self, user_id: str, holding_id: str) -> InvestmentHolding | None:
        """Fetch an investment holding only if owned by user_id."""
        stmt = select(InvestmentHolding).where(
            InvestmentHolding.id == holding_id, InvestmentHolding.user_id == user_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def save_holding(self, holding: InvestmentHolding) -> InvestmentHolding:
        """Commit mutations to an existing InvestmentHolding."""
        self._db.commit()
        self._db.refresh(holding)
        return holding

    def delete_holding(self, holding: InvestmentHolding) -> None:
        """Hard-delete a tenant-owned InvestmentHolding."""
        self._db.delete(holding)
        self._db.commit()

    def create_snapshot(
        self,
        *,
        user_id: str,
        holding: InvestmentHolding,
        recorded_at: date,
        value: Decimal,
        contribution_amount: Decimal,
    ) -> InvestmentSnapshot:
        """Persist a valuation snapshot and update the holding's current_value."""
        snap = InvestmentSnapshot(
            user_id=user_id,
            holding_id=holding.id,
            recorded_at=recorded_at,
            value=value,
            contribution_amount=contribution_amount,
        )
        holding.current_value = value
        self._db.add(snap)
        self._db.commit()
        self._db.refresh(snap)
        return snap
