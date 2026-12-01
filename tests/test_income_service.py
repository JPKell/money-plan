from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.repositories.income_repository import IncomeRepository
from app.repositories.user_repository import UserRepository
from app.schemas.income import (
    GigJobCreate,
    IncomeSourceCreate,
    PaycheckCreate,
    ShortfallForecastRequest,
)
from app.services.income_service import IncomeService
from app.utils.errors import AuthorizationError


def test_income_service_biweekly_gig_rollup_shortfall_and_tenant_boundary(
    db_session: Session,
) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="alice@example.com", display_name="Alice", password_hash="scrypt$a$b")
    u2 = users.create(email="bob@example.com", display_name="Bob", password_hash="scrypt$a$b")

    svc = IncomeService(IncomeRepository(db_session))
    biweekly = svc.create_source(
        u1.id,
        u1.id,
        IncomeSourceCreate(
            name="Hospital Shift",
            pay_structure="biweekly_variable",
            lookback_days=90,
            projection_mode="rolling_average",
        ),
    )
    svc.record_paycheck(
        u1.id,
        u1.id,
        PaycheckCreate(
            income_source_id=biweekly.id,
            pay_date=date(2026, 10, 15),
            net_amount=Decimal("1400.00"),
            hours_worked=Decimal("50"),
        ),
    )
    svc.record_paycheck(
        u1.id,
        u1.id,
        PaycheckCreate(
            income_source_id=biweekly.id,
            pay_date=date(2026, 11, 1),
            net_amount=Decimal("1600.00"),
            hours_worked=Decimal("50"),
        ),
    )

    gig = svc.create_source(
        u1.id,
        u1.id,
        IncomeSourceCreate(
            name="Bit Work",
            pay_structure="gig_bit_work",
            lookback_days=90,
            projection_mode="monthly_actuals",
        ),
    )
    svc.record_gig_job(
        u1.id,
        u1.id,
        GigJobCreate(
            income_source_id=gig.id,
            job_date=date(2026, 11, 5),
            label="Tutoring $20/hr",
            hourly_rate=Decimal("20.00"),
            hours_worked=Decimal("10"),
            net_amount=Decimal("200.00"),
            currency="USD",
            fx_rate_to_base=Decimal("1.0"),
        ),
    )
    svc.record_gig_job(
        u1.id,
        u1.id,
        GigJobCreate(
            income_source_id=gig.id,
            job_date=date(2026, 11, 12),
            label="Consulting $60/hr CAD",
            hourly_rate=Decimal("60.00"),
            hours_worked=Decimal("10"),
            net_amount=Decimal("600.00"),
            currency="CAD",
            fx_rate_to_base=Decimal("0.75"),
        ),
    )

    summary = svc.get_monthly_cash_flow(u1.id, u1.id, "2026-11")
    # Biweekly avg = 1500 -> 3250.00; Gig actuals = 200 + 450 = 650.00
    assert summary.normalized_monthly_net_income == Decimal("3900.00")
    assert summary.actual_monthly_income == Decimal("2250.00")

    streams_by_id = {s.source_id: s for s in summary.streams}
    assert streams_by_id[biweekly.id].rolling_average_monthly == Decimal("3250.00")
    assert streams_by_id[biweekly.id].rolling_average_per_deposit == Decimal("1500.00")
    assert streams_by_id[biweekly.id].last_pay_date == date(2026, 11, 1)
    assert streams_by_id[gig.id].rolling_average_monthly == Decimal("216.67")
    assert streams_by_id[gig.id].rolling_average_per_deposit == Decimal("325.00")
    assert streams_by_id[gig.id].last_pay_date == date(2026, 11, 12)

    forecast = svc.forecast_shortfall(
        u1.id,
        u1.id,
        ShortfallForecastRequest(
            income_source_id=biweekly.id,
            scheduled_weekly_hours=Decimal("22"),
            weekly_expense_baseline=Decimal("700.00"),
        ),
        as_of=date(2026, 11, 20),
    )
    # Effective hourly rate = 3000 / 100 = $30/hr -> 22 hrs = $660 < $700 baseline
    assert forecast.effective_hourly_take_home_rate == Decimal("30.00")
    assert forecast.projected_weekly_pay == Decimal("660.00")
    assert forecast.has_shortfall is True

    # Authorization boundary: User B cannot read User A's cash flow
    with pytest.raises(AuthorizationError):
        svc.get_monthly_cash_flow(u2.id, u1.id, "2026-11")
