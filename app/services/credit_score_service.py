"""
Purpose: Orchestrate tenant-scoped CRUD operations for credit score history tracking.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_credit_score_service.py
Invariants: All operations enforce actor_user_id == target_user_id and preserve score bounds 300-900.
"""

from __future__ import annotations

from app.repositories.credit_score_repository import CreditScoreRepository
from app.schemas.credit_score import CreditScoreCreate, CreditScoreRead, CreditScoreUpdate
from app.utils.errors import AuthorizationError, NotFoundError


class CreditScoreService:
    """Service layer managing per-user credit score readings."""

    def __init__(self, repo: CreditScoreRepository) -> None:
        self._repo = repo

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's credit scores.")

    def create_entry(
        self, actor_user_id: str, target_user_id: str, payload: CreditScoreCreate
    ) -> CreditScoreRead:
        """Record a new credit score reading for target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        entry = self._repo.create_entry(
            user_id=target_user_id,
            recorded_date=payload.recorded_date,
            score=payload.score,
            bureau=payload.bureau,
            notes=payload.notes,
        )
        return CreditScoreRead.model_validate(entry)

    def list_entries(self, actor_user_id: str, target_user_id: str) -> list[CreditScoreRead]:
        """List all credit score entries for target_user_id ordered newest first."""
        self._enforce_tenant(actor_user_id, target_user_id)
        return [CreditScoreRead.model_validate(e) for e in self._repo.list_entries(target_user_id)]

    def update_entry(
        self,
        actor_user_id: str,
        target_user_id: str,
        entry_id: str,
        payload: CreditScoreUpdate,
    ) -> CreditScoreRead:
        """Update fields of a tenant-owned credit score reading."""
        self._enforce_tenant(actor_user_id, target_user_id)
        entry = self._repo.get_entry(target_user_id, entry_id)
        if entry is None:
            raise NotFoundError("Credit score entry not found.", code="CREDIT_SCORE_NOT_FOUND")
        if payload.recorded_date is not None:
            entry.recorded_date = payload.recorded_date
        if payload.score is not None:
            entry.score = payload.score
        if payload.bureau is not None:
            entry.bureau = payload.bureau
        if payload.notes is not None:
            entry.notes = payload.notes.strip()
        return CreditScoreRead.model_validate(self._repo.save_entry(entry))

    def delete_entry(self, actor_user_id: str, target_user_id: str, entry_id: str) -> None:
        """Completely delete a tenant-owned credit score reading."""
        self._enforce_tenant(actor_user_id, target_user_id)
        entry = self._repo.get_entry(target_user_id, entry_id)
        if entry is None:
            raise NotFoundError("Credit score entry not found.", code="CREDIT_SCORE_NOT_FOUND")
        self._repo.delete_entry(entry)
