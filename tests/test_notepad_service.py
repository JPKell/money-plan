"""
Purpose: Verify tenant isolation and notepad CRUD orchestration in NotepadService.
Role: test
Patterns: none
Tests: tests/test_notepad_service.py
Invariants: Cross-tenant read or write attempts always fail closed with AuthorizationError.
"""

from __future__ import annotations

import pytest
from sqlalchemy.orm import Session

from app.repositories.notepad_repository import NotepadRepository
from app.repositories.user_repository import UserRepository
from app.schemas.notepad import NotepadUpdate
from app.services.notepad_service import NotepadService
from app.utils.errors import AuthorizationError


def test_notepad_service_get_save_and_tenant_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="notes_s1@example.com", display_name="S1", password_hash="scrypt$a$b")
    u2 = users.create(email="notes_s2@example.com", display_name="S2", password_hash="scrypt$a$b")

    svc = NotepadService(NotepadRepository(db_session))
    pad = svc.get_notepad(u1.id, u1.id)
    assert pad.user_id == u1.id
    assert pad.content == ""

    saved = svc.save_notepad(u1.id, u1.id, NotepadUpdate(content="Debt-free goal: Dec 2027"))
    assert saved.content == "Debt-free goal: Dec 2027"
    assert svc.get_notepad(u1.id, u1.id).content == "Debt-free goal: Dec 2027"

    with pytest.raises(AuthorizationError):
        svc.get_notepad(u2.id, u1.id)

    with pytest.raises(AuthorizationError):
        svc.save_notepad(u2.id, u1.id, NotepadUpdate(content="tampered"))
