from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.repositories.income_repository import IncomeRepository
from app.repositories.savings_repository import SavingsRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.repositories.user_repository import UserRepository
from app.schemas.savings_investments import (
    SavingsContributionCreate,
    SavingsGoalCreate,
    SurplusAllocationRequest,
)
from app.schemas.spending_plan import SpendingPlanUpsert
from app.services.income_service import IncomeService
from app.services.savings_service import SavingsService
from app.services.spending_plan_service import SpendingPlanService
from app.utils.errors import AuthorizationError, ValidationError


def test_savings_service_contributions_surplus_and_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="ss1@example.com", display_name="S1", password_hash="scrypt$a$b")
    u2 = users.create(email="ss2@example.com", display_name="S2", password_hash="scrypt$a$b")

    plan_svc = SpendingPlanService(
        SpendingPlanRepository(db_session), IncomeService(IncomeRepository(db_session))
    )
    plan_svc.upsert_plan(
        u1.id,
        u1.id,
        SpendingPlanUpsert(month_year="2026-11", income_override_amount=Decimal("1000.00")),
    )
    svc = SavingsService(SavingsRepository(db_session), plan_svc)
    goal = svc.create_goal(
        u1.id,
        u1.id,
        SavingsGoalCreate(
            name="Prudent Reserve",
            goal_type="prudent_reserve",
            target_amount=Decimal("2000.00"),
            current_amount=Decimal("500.00"),
            target_date=date(2027, 11, 1),
        ),
    )
    svc.record_contribution(
        u1.id,
        u1.id,
        goal.id,
        SavingsContributionCreate(amount=Decimal("250.00"), contributed_at=date(2026, 11, 15)),
    )
    goals = svc.list_goals(u1.id, u1.id, as_of=date(2026, 11, 1))
    assert goals[0].current_amount == Decimal("750.00")

    split = svc.allocate_surplus(
        u1.id,
        u1.id,
        SurplusAllocationRequest(
            month_year="2026-11",
            savings_pct=Decimal("50"),
            investment_pct=Decimal("25"),
            extra_debt_pct=Decimal("25"),
        ),
    )
    assert split.to_savings_goals == Decimal("500.00")
    assert split.to_investments == Decimal("250.00")
    assert split.to_extra_debt_payment == Decimal("250.00")
    assert split.goal_allocations[0]["amount"] == "500.00"

    with pytest.raises(ValidationError):
        svc.allocate_surplus(
            u1.id,
            u1.id,
            SurplusAllocationRequest(
                month_year="2026-11",
                savings_pct=Decimal("60"),
                investment_pct=Decimal("30"),
                extra_debt_pct=Decimal("20"),
            ),
        )

    with pytest.raises(AuthorizationError):
        svc.list_goals(u2.id, u1.id)
