from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.repositories.debt_repository import DebtRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.repositories.user_repository import UserRepository
from app.schemas.income import IncomeSourceCreate
from app.schemas.pressure_relief import DebtCreate, TargetDateRequest, WhatIfDeltaRequest
from app.schemas.spending_plan import BudgetCategoryUpdate, SpendingPlanUpsert
from app.services.debt_service import DebtService, export_prg_summary
from app.services.income_service import IncomeService
from app.services.spending_plan_service import SpendingPlanService
from app.utils.errors import AuthorizationError


def test_debt_service_solvency_target_date_prg_and_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="prg1@example.com", display_name="PRG 1", password_hash="scrypt$a$b")
    u2 = users.create(email="prg2@example.com", display_name="PRG 2", password_hash="scrypt$a$b")

    income_svc = IncomeService(IncomeRepository(db_session))
    income_svc.create_source(
        u1.id,
        u1.id,
        IncomeSourceCreate(
            name="Salary", pay_structure="fixed_monthly", fixed_monthly_amount=Decimal("4000.00")
        ),
    )
    plan_repo = SpendingPlanRepository(db_session)
    plan_svc = SpendingPlanService(plan_repo, income_svc)
    plan = plan_svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-11"))
    housing = next(c for c in plan.categories if "Housing" in c.name)
    plan_svc.update_category(
        u1.id, u1.id, housing.id, BudgetCategoryUpdate(planned_amount=Decimal("1800.00"))
    )

    debt_svc = DebtService(DebtRepository(db_session), income_svc, plan_repo)
    debt_svc.create_debt(
        u1.id,
        u1.id,
        DebtCreate(
            creditor_name="Card A",
            balance=Decimal("3000.00"),
            apr=Decimal("20.00"),
            min_payment=Decimal("90.00"),
            planned_payment=Decimal("250.00"),
        ),
    )
    debt_svc.create_debt(
        u1.id,
        u1.id,
        DebtCreate(
            creditor_name="LOC B",
            balance=Decimal("2000.00"),
            apr=Decimal("11.00"),
            min_payment=Decimal("60.00"),
            planned_payment=Decimal("150.00"),
        ),
    )

    solv = debt_svc.compute_solvency(u1.id, u1.id, "2026-11")
    assert solv.net_monthly_margin == Decimal("2200.00")
    assert solv.total_debt_balance == Decimal("5000.00")

    solved = debt_svc.solve_target_date(
        u1.id,
        u1.id,
        TargetDateRequest(target_date=date(2027, 11, 1), month_year="2026-11"),
        start_date=date(2026, 11, 1),
    )
    assert solved.is_feasible is True
    assert solved.shortfall_to_goal == Decimal("0.00")

    what_if = debt_svc.simulate_what_if(
        u1.id,
        u1.id,
        WhatIfDeltaRequest(delta_monthly_payment=Decimal("100.00")),
        start_date=date(2026, 11, 1),
    )
    assert what_if.lifetime_interest_delta < Decimal("0.00")

    prg = export_prg_summary(debt_svc, u1.id, u1.id, "2026-11")
    assert "Pressure Relief Group (PRG) Summary" in prg.markdown
    assert "Card A" in prg.markdown

    with pytest.raises(AuthorizationError):
        debt_svc.compute_solvency(u2.id, u1.id, "2026-11")
