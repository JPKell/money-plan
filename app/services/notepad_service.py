"""
Purpose: Orchestrate tenant-scoped retrieval and persistence for each user's personal notepad.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_notepad_service.py
Invariants: All operations enforce actor_user_id == target_user_id so notes remain strictly private per user.
"""

from __future__ import annotations

from app.repositories.notepad_repository import NotepadRepository
from app.schemas.notepad import NotepadRead, NotepadUpdate
from app.utils.errors import AuthorizationError


class NotepadService:
    """Service layer managing each user account's private persistent notepad."""

    def __init__(self, repo: NotepadRepository) -> None:
        self._repo = repo

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's notepad.")

    def get_notepad(self, actor_user_id: str, target_user_id: str) -> NotepadRead:
        """Return target_user_id's notepad, creating an empty one if needed."""
        self._enforce_tenant(actor_user_id, target_user_id)
        notepad = self._repo.get_or_create(target_user_id)
        return NotepadRead.model_validate(notepad)

    def save_notepad(
        self, actor_user_id: str, target_user_id: str, payload: NotepadUpdate
    ) -> NotepadRead:
        """Persist updated notepad content strictly for target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        notepad = self._repo.upsert_content(target_user_id, payload.content)
        return NotepadRead.model_validate(notepad)
