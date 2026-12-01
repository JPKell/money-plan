from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.repositories.income_repository import IncomeRepository
from app.repositories.user_repository import UserRepository


def test_income_repository_enforces_tenant_scoping(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="u1@example.com", display_name="U1", password_hash="scrypt$a$b")
    u2 = users.create(email="u2@example.com", display_name="U2", password_hash="scrypt$a$b")

    repo = IncomeRepository(db_session)
    src = repo.create_source(
        user_id=u1.id,
        name="Day Job",
        pay_structure="biweekly_variable",
        fixed_monthly_amount=None,
        target_weekly_hours=Decimal("30"),
        lookback_days=90,
        projection_mode="rolling_average",
    )
    repo.create_paycheck(
        user_id=u1.id,
        income_source_id=src.id,
        pay_date=date(2026, 11, 1),
        net_amount=Decimal("1500.00"),
        gross_amount=Decimal("1900.00"),
        hours_worked=Decimal("60"),
    )

    assert repo.get_source(u1.id, src.id) is not None
    assert repo.get_source(u2.id, src.id) is None
    assert len(repo.list_paychecks(u1.id)) == 1
    assert repo.list_paychecks(u2.id) == []
