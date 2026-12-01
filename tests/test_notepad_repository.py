"""
Purpose: Verify tenant-scoped persistence and isolation for NotepadRepository.
Role: test
Patterns: none
Tests: tests/test_notepad_repository.py
Invariants: Uses isolated per-test SQLite sessions; verifies one-to-one user isolation.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.repositories.notepad_repository import NotepadRepository
from app.repositories.user_repository import UserRepository


def test_notepad_repository_persists_and_isolates_per_user(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="notes_r1@example.com", display_name="N1", password_hash="scrypt$a$b")
    u2 = users.create(email="notes_r2@example.com", display_name="N2", password_hash="scrypt$a$b")

    repo = NotepadRepository(db_session)
    assert repo.get_by_user(u1.id) is None

    initial = repo.get_or_create(u1.id)
    assert initial.user_id == u1.id
    assert initial.content == ""

    updated = repo.upsert_content(u1.id, "PRG meeting notes:\n- Call sponsor on Friday")
    assert updated.id == initial.id
    assert updated.content == "PRG meeting notes:\n- Call sponsor on Friday"

    # User 2 gets a completely separate notepad
    u2_pad = repo.get_or_create(u2.id)
    assert u2_pad.id != initial.id
    assert u2_pad.content == ""

    # Clearing notes persists empty string without losing row identity
    cleared = repo.upsert_content(u1.id, "")
    assert cleared.id == initial.id
    assert cleared.content == ""
