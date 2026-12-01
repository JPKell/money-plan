"""
Purpose: Tenant-scoped SQLAlchemy repository for trigger logs and daily abstinence check-ins.
Role: repository
Patterns: repository-pattern
Tests: tests/test_recovery_repository.py
Invariants: All queries filter explicitly by user_id; daily check-in uniqueness is checked before insert.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AbstinenceCheckin, TriggerLog


class RecoveryRepository:
    """Repository owning persistence for `trigger_logs` and `abstinence_checkins`."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def create_trigger(
        self,
        *,
        user_id: str,
        occurred_at: datetime,
        urge_intensity: int,
        emotions: list[str],
        situation: str,
        spent_money: bool,
        amount: Decimal | None,
        alternative_action: str,
    ) -> TriggerLog:
        """Persist a structured emotional/situational spending trigger."""
        rec = TriggerLog(
            user_id=user_id,
            occurred_at=occurred_at,
            urge_intensity=urge_intensity,
            emotions=[e.strip().lower() for e in emotions if e.strip()],
            situation=situation,
            spent_money=spent_money,
            amount=amount,
            alternative_action=alternative_action,
        )
        self._db.add(rec)
        self._db.commit()
        self._db.refresh(rec)
        return rec

    def get_trigger(self, user_id: str, trigger_id: str) -> TriggerLog | None:
        """Fetch a single trigger log only if owned by user_id."""
        stmt = select(TriggerLog).where(
            TriggerLog.id == trigger_id, TriggerLog.user_id == user_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def save_trigger(self, rec: TriggerLog) -> TriggerLog:
        """Commit mutations to an existing TriggerLog."""
        self._db.commit()
        self._db.refresh(rec)
        return rec

    def delete_trigger(self, rec: TriggerLog) -> None:
        """Hard-delete a tenant-owned TriggerLog."""
        self._db.delete(rec)
        self._db.commit()

    def list_triggers(
        self, user_id: str, *, since_dt: datetime | None = None
    ) -> list[TriggerLog]:
        """List trigger logs for user_id, optionally filtered by occurred_at >= since_dt."""
        stmt = select(TriggerLog).where(TriggerLog.user_id == user_id)
        if since_dt is not None:
            stmt = stmt.where(TriggerLog.occurred_at >= since_dt)
        stmt = stmt.order_by(TriggerLog.occurred_at.desc())
        return list(self._db.execute(stmt).scalars().all())

    def get_checkin_by_date(self, user_id: str, checkin_date: date) -> AbstinenceCheckin | None:
        """Fetch a user's abstinence check-in for a specific calendar date."""
        stmt = select(AbstinenceCheckin).where(
            AbstinenceCheckin.user_id == user_id,
            AbstinenceCheckin.checkin_date == checkin_date,
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def create_checkin(
        self,
        *,
        user_id: str,
        checkin_date: date,
        is_abstinent: bool,
        reflection_note: str,
    ) -> AbstinenceCheckin:
        """Insert a daily abstinence check-in record."""
        rec = AbstinenceCheckin(
            user_id=user_id,
            checkin_date=checkin_date,
            is_abstinent=is_abstinent,
            reflection_note=reflection_note,
        )
        self._db.add(rec)
        self._db.commit()
        self._db.refresh(rec)
        return rec

    def list_checkins(self, user_id: str) -> list[AbstinenceCheckin]:
        """List all abstinence check-ins for user_id ordered newest first."""
        stmt = (
            select(AbstinenceCheckin)
            .where(AbstinenceCheckin.user_id == user_id)
            .order_by(AbstinenceCheckin.checkin_date.desc())
        )
        return list(self._db.execute(stmt).scalars().all())
