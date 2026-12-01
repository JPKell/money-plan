from decimal import Decimal

from sqlalchemy.orm import Session

from app.repositories.account_repository import AccountRepository
from app.repositories.user_repository import UserRepository


def test_account_repository_tenant_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="acc1@example.com", display_name="A1", password_hash="scrypt$a$b")
    u2 = users.create(email="acc2@example.com", display_name="A2", password_hash="scrypt$a$b")

    repo = AccountRepository(db_session)
    acc = repo.create_account(
        user_id=u1.id,
        name="TD Chequing",
        account_type="checking",
        institution="TD",
        last_four="4102",
        current_balance=Decimal("1250.00"),
        credit_limit=None,
        currency="CAD",
        notes="Primary bank account",
    )
    assert repo.get_account(u1.id, acc.id) is not None
    assert repo.get_account(u2.id, acc.id) is None
    assert len(repo.list_accounts(u1.id)) == 1
    assert len(repo.list_accounts(u2.id)) == 0
