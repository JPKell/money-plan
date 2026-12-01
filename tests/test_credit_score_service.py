"""
Purpose: Verify tenant isolation and full CRUD contracts for CreditScoreService.
Role: test
Patterns: contract-first-test
Tests: tests/test_credit_score_service.py
Invariants: Scores remain bounded 300-900 and strictly scoped by user_id.
"""

from datetime import date

import pytest
from sqlalchemy.orm import Session

from app.repositories.credit_score_repository import CreditScoreRepository
from app.repositories.user_repository import UserRepository
from app.schemas.credit_score import CreditScoreCreate, CreditScoreUpdate
from app.services.credit_score_service import CreditScoreService
from app.utils.errors import AuthorizationError, NotFoundError


def test_credit_score_service_crud_and_tenant_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="cs1@example.com", display_name="CS1", password_hash="scrypt$a$b")
    u2 = users.create(email="cs2@example.com", display_name="CS2", password_hash="scrypt$a$b")

    svc = CreditScoreService(CreditScoreRepository(db_session))

    e1 = svc.create_entry(
        u1.id,
        u1.id,
        CreditScoreCreate(
            recorded_date=date(2026, 4, 1),
            score=640,
            bureau="equifax",
            notes="Baseline score",
        ),
    )
    e2 = svc.create_entry(
        u1.id,
        u1.id,
        CreditScoreCreate(
            recorded_date=date(2026, 5, 1),
            score=668,
            bureau="transunion",
            notes="Paid down Visa",
        ),
    )

    listed = svc.list_entries(u1.id, u1.id)
    assert [r.id for r in listed] == [e2.id, e1.id]
    assert svc.list_entries(u2.id, u2.id) == []

    updated = svc.update_entry(
        u1.id,
        u1.id,
        e2.id,
        CreditScoreUpdate(score=675, bureau="equifax", notes="Updated after statement"),
    )
    assert updated.score == 675
    assert updated.bureau == "equifax"
    assert updated.notes == "Updated after statement"

    with pytest.raises(NotFoundError):
        svc.update_entry(u2.id, u2.id, e2.id, CreditScoreUpdate(score=700))

    with pytest.raises(AuthorizationError):
        svc.list_entries(u2.id, u1.id)

    svc.delete_entry(u1.id, u1.id, e1.id)
    remaining = svc.list_entries(u1.id, u1.id)
    assert [r.id for r in remaining] == [e2.id]
