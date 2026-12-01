from decimal import Decimal

from sqlalchemy.orm import Session

from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.repositories.user_repository import UserRepository


def test_spending_plan_repository_tenant_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="sp1@example.com", display_name="U1", password_hash="scrypt$a$b")
    u2 = users.create(email="sp2@example.com", display_name="U2", password_hash="scrypt$a$b")
    repo = SpendingPlanRepository(db_session)
    plan = repo.create_plan(
        user_id=u1.id,
        month_year="2026-11",
        computed_monthly_net_income=Decimal("3500.00"),
        income_override_amount=None,
        daily_limit=Decimal("50.00"),
        weekly_limit=Decimal("300.00"),
    )
    assert repo.get_plan_by_id(u1.id, plan.id) is not None
    assert repo.get_plan_by_id(u2.id, plan.id) is None
