from decimal import Decimal

from sqlalchemy.orm import Session

from app.repositories.debt_repository import DebtRepository
from app.repositories.user_repository import UserRepository


def test_debt_repository_tenant_scoping(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="d1@example.com", display_name="D1", password_hash="scrypt$a$b")
    u2 = users.create(email="d2@example.com", display_name="D2", password_hash="scrypt$a$b")
    repo = DebtRepository(db_session)
    d = repo.create_debt(
        user_id=u1.id,
        creditor_name="Visa",
        debt_type="credit_card",
        balance=Decimal("2500.00"),
        apr=Decimal("19.99"),
        min_payment=Decimal("75.00"),
        planned_payment=Decimal("150.00"),
        target_payoff_date=None,
    )
    assert repo.get_debt(u1.id, d.id) is not None
    assert repo.get_debt(u2.id, d.id) is None
    assert repo.list_debts(u2.id) == []
