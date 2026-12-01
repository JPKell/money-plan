"""
Purpose: Tenant-scoped SQLAlchemy repository for per-user persistent notepad storage.
Role: repository
Patterns: repository-pattern
Tests: tests/test_notepad_repository.py
Invariants: Every read and write filters explicitly by user_id to guarantee multi-tenant isolation.
"""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import UserNotepad


class NotepadRepository:
    """Repository owning persistence for the `user_notepads` table."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_by_user(self, user_id: str) -> UserNotepad | None:
        """Fetch the notepad record strictly belonging to user_id."""
        stmt = select(UserNotepad).where(UserNotepad.user_id == user_id)
        return self._db.execute(stmt).scalar_one_or_none()

    def get_or_create(self, user_id: str) -> UserNotepad:
        """Return user_id's notepad, initializing an empty record on first access."""
        existing = self.get_by_user(user_id)
        if existing is not None:
            return existing
        notepad = UserNotepad(user_id=user_id, content="")
        self._db.add(notepad)
        self._db.commit()
        self._db.refresh(notepad)
        return notepad

    def upsert_content(self, user_id: str, content: str) -> UserNotepad:
        """Create or update user_id's notepad content and refresh updated_at."""
        notepad = self.get_by_user(user_id)
        if notepad is None:
            notepad = UserNotepad(user_id=user_id, content=content)
            self._db.add(notepad)
        else:
            notepad.content = content
            notepad.updated_at = datetime.now(UTC)
            self._db.add(notepad)
        self._db.commit()
        self._db.refresh(notepad)
        return notepad
