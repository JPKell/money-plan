"""
Purpose: Tenant-scoped SQLAlchemy repository for per-user credit score entries.
Role: repository
Patterns: repository-pattern
Tests: tests/test_credit_score_service.py
Invariants: Every read/write explicitly filters by user_id for strict tenant isolation.
"""

from __future__ import annotations

from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import CreditScoreEntry


class CreditScoreRepository:
    """Repository owning persistence for `credit_score_entries`."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def create_entry(
        self,
        *,
        user_id: str,
        recorded_date: date,
        score: int,
        bureau: str,
        notes: str,
    ) -> CreditScoreEntry:
        """Persist a new credit score reading scoped to user_id."""
        entry = CreditScoreEntry(
            user_id=user_id,
            recorded_date=recorded_date,
            score=score,
            bureau=bureau,
            notes=notes.strip(),
        )
        self._db.add(entry)
        self._db.commit()
        self._db.refresh(entry)
        return entry

    def list_entries(self, user_id: str) -> list[CreditScoreEntry]:
        """List all credit score entries for user_id ordered newest first."""
        stmt = (
            select(CreditScoreEntry)
            .where(CreditScoreEntry.user_id == user_id)
            .order_by(CreditScoreEntry.recorded_date.desc(), CreditScoreEntry.created_at.desc())
        )
        return list(self._db.execute(stmt).scalars().all())

    def get_entry(self, user_id: str, entry_id: str) -> CreditScoreEntry | None:
        """Fetch a single credit score entry only if owned by user_id."""
        stmt = select(CreditScoreEntry).where(
            CreditScoreEntry.id == entry_id, CreditScoreEntry.user_id == user_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def save_entry(self, entry: CreditScoreEntry) -> CreditScoreEntry:
        """Commit mutations to an existing CreditScoreEntry."""
        self._db.commit()
        self._db.refresh(entry)
        return entry

    def delete_entry(self, entry: CreditScoreEntry) -> None:
        """Hard-delete a tenant-owned CreditScoreEntry."""
        self._db.delete(entry)
        self._db.commit()
