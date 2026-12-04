"""
Purpose: Tenant-scoped SQLAlchemy repository for income sources, paychecks, and gig job records.
Role: repository
Patterns: repository-pattern
Tests: tests/test_income_repository.py
Invariants: Every query filters explicitly by user_id to guarantee multi-tenant isolation.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import GigJob, IncomeSource, PaycheckRecord, Transaction


class IncomeRepository:
    """Repository owning tenant-scoped persistence for flexible income streams and ledgers."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def create_source(
        self,
        *,
        user_id: str,
        name: str,
        pay_structure: str,
        fixed_monthly_amount: Decimal | None,
        target_weekly_hours: Decimal | None,
        lookback_days: int,
        projection_mode: str,
        payment_account_id: str | None = None,
        is_active: bool = True,
    ) -> IncomeSource:
        """Persist a new IncomeSource scoped to user_id."""
        source = IncomeSource(
            user_id=user_id,
            payment_account_id=payment_account_id,
            name=name.strip(),
            pay_structure=pay_structure,
            fixed_monthly_amount=fixed_monthly_amount,
            target_weekly_hours=target_weekly_hours,
            lookback_days=lookback_days,
            projection_mode=projection_mode,
            is_active=is_active,
        )
        self._db.add(source)
        self._db.commit()
        self._db.refresh(source)
        return source

    def list_sources(self, user_id: str, *, active_only: bool = False) -> list[IncomeSource]:
        """List income sources belonging strictly to user_id."""
        stmt = select(IncomeSource).where(IncomeSource.user_id == user_id)
        if active_only:
            stmt = stmt.where(IncomeSource.is_active.is_(True))
        stmt = stmt.order_by(IncomeSource.created_at.asc())
        return list(self._db.execute(stmt).scalars().all())

    def get_source(self, user_id: str, source_id: str) -> IncomeSource | None:
        """Fetch a single income source only if owned by user_id."""
        stmt = select(IncomeSource).where(
            IncomeSource.id == source_id, IncomeSource.user_id == user_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def save_source(self, source: IncomeSource) -> IncomeSource:
        """Commit mutations to an existing IncomeSource."""
        self._db.commit()
        self._db.refresh(source)
        return source

    def delete_source(self, source: IncomeSource) -> None:
        """Hard-delete a tenant-owned IncomeSource."""
        self._db.delete(source)
        self._db.commit()

    def get_paycheck(self, user_id: str, paycheck_id: str) -> PaycheckRecord | None:
        """Fetch a single paycheck record only if owned by user_id."""
        stmt = select(PaycheckRecord).where(
            PaycheckRecord.id == paycheck_id, PaycheckRecord.user_id == user_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def save_paycheck(self, rec: PaycheckRecord) -> PaycheckRecord:
        """Commit mutations to an existing PaycheckRecord."""
        self._db.commit()
        self._db.refresh(rec)
        return rec

    def delete_paycheck(self, rec: PaycheckRecord) -> None:
        """Hard-delete a tenant-owned PaycheckRecord."""
        self._db.delete(rec)
        self._db.commit()

    def get_gig_job(self, user_id: str, job_id: str) -> GigJob | None:
        """Fetch a single gig job only if owned by user_id."""
        stmt = select(GigJob).where(GigJob.id == job_id, GigJob.user_id == user_id)
        return self._db.execute(stmt).scalar_one_or_none()

    def save_gig_job(self, job: GigJob) -> GigJob:
        """Commit mutations to an existing GigJob."""
        self._db.commit()
        self._db.refresh(job)
        return job

    def delete_gig_job(self, job: GigJob) -> None:
        """Hard-delete a tenant-owned GigJob."""
        self._db.delete(job)
        self._db.commit()

    def create_paycheck(
        self,
        *,
        user_id: str,
        income_source_id: str,
        pay_date: date,
        net_amount: Decimal,
        gross_amount: Decimal | None,
        hours_worked: Decimal | None,
        payment_account_id: str | None = None,
    ) -> PaycheckRecord:
        """Persist a paycheck record linked to a tenant-owned income source."""
        rec = PaycheckRecord(
            user_id=user_id,
            income_source_id=income_source_id,
            payment_account_id=payment_account_id,
            pay_date=pay_date,
            net_amount=net_amount,
            gross_amount=gross_amount,
            hours_worked=hours_worked,
        )
        self._db.add(rec)
        self._db.commit()
        self._db.refresh(rec)
        return rec

    def list_paychecks(
        self,
        user_id: str,
        *,
        income_source_id: str | None = None,
        since_date: date | None = None,
        until_date: date | None = None,
    ) -> list[PaycheckRecord]:
        """Query paychecks scoped to user_id with optional source and date-window filters."""
        stmt = select(PaycheckRecord).where(PaycheckRecord.user_id == user_id)
        if income_source_id is not None:
            stmt = stmt.where(PaycheckRecord.income_source_id == income_source_id)
        if since_date is not None:
            stmt = stmt.where(PaycheckRecord.pay_date >= since_date)
        if until_date is not None:
            stmt = stmt.where(PaycheckRecord.pay_date <= until_date)
        stmt = stmt.order_by(PaycheckRecord.pay_date.desc())
        return list(self._db.execute(stmt).scalars().all())

    def create_gig_job(
        self,
        *,
        user_id: str,
        income_source_id: str,
        job_date: date,
        label: str,
        hourly_rate: Decimal | None,
        hours_worked: Decimal | None,
        net_amount: Decimal,
        currency: str,
        base_currency_amount: Decimal,
        payment_account_id: str | None = None,
    ) -> GigJob:
        """Persist a gig/bit-work job record scoped to user_id."""
        job = GigJob(
            user_id=user_id,
            income_source_id=income_source_id,
            payment_account_id=payment_account_id,
            job_date=job_date,
            label=label.strip(),
            hourly_rate=hourly_rate,
            hours_worked=hours_worked,
            net_amount=net_amount,
            currency=currency.upper(),
            base_currency_amount=base_currency_amount,
        )
        self._db.add(job)
        self._db.commit()
        self._db.refresh(job)
        return job

    def list_gig_jobs(
        self,
        user_id: str,
        *,
        income_source_id: str | None = None,
        since_date: date | None = None,
        until_date: date | None = None,
    ) -> list[GigJob]:
        """Query gig jobs scoped to user_id with optional source and date-window filters."""
        stmt = select(GigJob).where(GigJob.user_id == user_id)
        if income_source_id is not None:
            stmt = stmt.where(GigJob.income_source_id == income_source_id)
        if since_date is not None:
            stmt = stmt.where(GigJob.job_date >= since_date)
        if until_date is not None:
            stmt = stmt.where(GigJob.job_date <= until_date)
        stmt = stmt.order_by(GigJob.job_date.desc())
        return list(self._db.execute(stmt).scalars().all())

    def sum_monthly_expenses(self, user_id: str, start_date: date, end_date: date) -> Decimal:
        """Sum transaction expenses for user_id within [start_date, end_date]."""
        stmt = select(Transaction.amount).where(
            Transaction.user_id == user_id,
            Transaction.date >= start_date,
            Transaction.date <= end_date,
        )
        amounts = list(self._db.execute(stmt).scalars().all())
        return sum(amounts, Decimal("0.00"))
