from decimal import Decimal

from sqlalchemy.orm import Session

from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.repositories.user_repository import UserRepository
from app.services.category_seeder import DEFAULT_CATEGORIES, seed_default_categories


def test_category_seeder_populates_all_four_groups(db_session: Session) -> None:
    u = UserRepository(db_session).create(
        email="seed@example.com", display_name="Seed User", password_hash="scrypt$a$b"
    )
    repo = SpendingPlanRepository(db_session)
    plan = repo.create_plan(
        user_id=u.id,
        month_year="2026-11",
        computed_monthly_net_income=Decimal("4000.00"),
        income_override_amount=None,
        daily_limit=None,
        weekly_limit=None,
    )
    seeded = seed_default_categories(repo, user_id=u.id, plan_id=plan.id)
    assert len(seeded) == len(DEFAULT_CATEGORIES)
    types = {c.type for c in seeded}
    assert types == {"fixed_essential", "variable", "debt_payment", "savings"}
    assert all(c.is_system_template for c in seeded)
