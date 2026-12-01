from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.repositories.debt_repository import DebtRepository
from app.repositories.investment_repository import InvestmentRepository
from app.repositories.savings_repository import SavingsRepository
from app.repositories.user_repository import UserRepository
from app.schemas.savings_investments import InvestmentHoldingCreate, InvestmentSnapshotCreate
from app.services.investment_service import InvestmentService
from app.utils.errors import AuthorizationError


def test_investment_service_forecast_net_worth_and_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="is1@example.com", display_name="I1", password_hash="scrypt$a$b")
    u2 = users.create(email="is2@example.com", display_name="I2", password_hash="scrypt$a$b")

    sav_repo = SavingsRepository(db_session)
    sav_repo.create_goal(
        user_id=u1.id,
        name="Prudent Reserve",
        goal_type="prudent_reserve",
        target_amount=Decimal("5000.00"),
        current_amount=Decimal("2000.00"),
        target_date=None,
        priority_order=1,
        linked_category_id=None,
    )
    debt_repo = DebtRepository(db_session)
    debt_repo.create_debt(
        user_id=u1.id,
        creditor_name="Card",
        debt_type="credit_card",
        balance=Decimal("3000.00"),
        apr=Decimal("18.00"),
        min_payment=Decimal("90.00"),
        planned_payment=Decimal("200.00"),
        target_payoff_date=None,
    )

    svc = InvestmentService(InvestmentRepository(db_session), sav_repo, debt_repo)
    h = svc.create_holding(
        u1.id,
        u1.id,
        InvestmentHoldingCreate(
            account_name="Retirement 401k",
            asset_class="retirement_account",
            ticker_or_label="Target 2050",
            current_value=Decimal("10000.00"),
            expected_annual_return_pct=Decimal("7.50"),
            monthly_contribution=Decimal("300.00"),
        ),
    )
    svc.record_snapshot(
        u1.id,
        u1.id,
        h.id,
        InvestmentSnapshotCreate(
            recorded_at=date(2026, 11, 20),
            value=Decimal("10500.00"),
            contribution_amount=Decimal("300.00"),
        ),
    )

    proj = svc.forecast_growth(u1.id, u1.id, years=20)
    assert proj.starting_value == Decimal("10500.00")
    assert proj.ending_value > proj.total_principal_contributed
    assert proj.allocation_by_asset_class[0].allocation_pct == Decimal("100.00")

    nw = svc.get_net_worth(u1.id, u1.id)
    assert nw.total_savings == Decimal("2000.00")
    assert nw.total_investments == Decimal("10500.00")
    assert nw.total_unsecured_debt == Decimal("3000.00")
    assert nw.net_worth == Decimal("9500.00")

    with pytest.raises(AuthorizationError):
        svc.get_net_worth(u2.id, u1.id)
