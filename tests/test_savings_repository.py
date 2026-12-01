from decimal import Decimal

from sqlalchemy.orm import Session

from app.repositories.savings_repository import SavingsRepository
from app.repositories.user_repository import UserRepository


def test_savings_repository_tenant_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="sav1@example.com", display_name="S1", password_hash="scrypt$a$b")
    u2 = users.create(email="sav2@example.com", display_name="S2", password_hash="scrypt$a$b")
    repo = SavingsRepository(db_session)
    goal = repo.create_goal(
        user_id=u1.id,
        name="Prudent Reserve",
        goal_type="prudent_reserve",
        target_amount=Decimal("5000.00"),
        current_amount=Decimal("500.00"),
        target_date=None,
        priority_order=1,
        linked_category_id=None,
    )
    assert repo.get_goal(u1.id, goal.id) is not None
    assert repo.get_goal(u2.id, goal.id) is None
