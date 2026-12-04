from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.repositories.account_repository import AccountRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.user_repository import UserRepository
from app.schemas.account import PaymentAccountCreate
from app.schemas.income import (
    GigJobCreate,
    GigJobUpdate,
    IncomeSourceCreate,
    IncomeSourceUpdate,
    PaycheckCreate,
    PaycheckUpdate,
    ShortfallForecastRequest,
)
from app.services.account_service import AccountService
from app.services.income_service import IncomeService
from app.utils.errors import AuthorizationError, NotFoundError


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


def test_income_service_target_account_default_override_reconciliation_and_isolation(
    db_session: Session,
) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="inc_acc1@example.com", display_name="A1", password_hash="scrypt$a$b")
    u2 = users.create(email="inc_acc2@example.com", display_name="A2", password_hash="scrypt$a$b")

    acc_repo = AccountRepository(db_session)
    acc_svc = AccountService(acc_repo)
    checking = acc_svc.create_account(
        u1.id,
        u1.id,
        PaymentAccountCreate(
            name="TD Chequing",
            account_type="checking",
            current_balance=Decimal("1000.00"),
        ),
    )
    savings = acc_svc.create_account(
        u1.id,
        u1.id,
        PaymentAccountCreate(
            name="Savings Vault",
            account_type="savings",
            current_balance=Decimal("200.00"),
        ),
    )
    other_acc = acc_svc.create_account(
        u2.id,
        u2.id,
        PaymentAccountCreate(
            name="Bob Chequing",
            account_type="checking",
            current_balance=Decimal("500.00"),
        ),
    )

    svc = IncomeService(IncomeRepository(db_session))

    # Reject cross-tenant default account on source creation
    with pytest.raises(NotFoundError):
        svc.create_source(
            u1.id,
            u1.id,
            IncomeSourceCreate(
                name="Bad Source",
                pay_structure="biweekly_variable",
                payment_account_id=other_acc.id,
            ),
        )

    # Create source with default target account
    src = svc.create_source(
        u1.id,
        u1.id,
        IncomeSourceCreate(
            name="Main Job",
            pay_structure="biweekly_variable",
            payment_account_id=checking.id,
        ),
    )
    assert src.payment_account_id == checking.id

    # 1. Recording a paycheck omitting payment_account_id inherits source default and credits account
    pc1 = svc.record_paycheck(
        u1.id,
        u1.id,
        PaycheckCreate(
            income_source_id=src.id,
            pay_date=date(2026, 11, 1),
            net_amount=Decimal("1500.00"),
        ),
    )
    assert pc1.payment_account_id == checking.id
    assert acc_repo.get_account(u1.id, checking.id).current_balance == Decimal("2500.00")  # type: ignore[union-attr]

    # 2. Recording a paycheck with explicit payment_account_id=None does NOT inherit default
    pc_none = svc.record_paycheck(
        u1.id,
        u1.id,
        PaycheckCreate(
            income_source_id=src.id,
            pay_date=date(2026, 11, 2),
            net_amount=Decimal("400.00"),
            payment_account_id=None,
        ),
    )
    assert pc_none.payment_account_id is None
    assert acc_repo.get_account(u1.id, checking.id).current_balance == Decimal("2500.00")  # type: ignore[union-attr]

    # 3. Updating paycheck amount and switching target account reconciles both accounts
    pc1_updated = svc.update_paycheck(
        u1.id,
        u1.id,
        pc1.id,
        PaycheckUpdate(net_amount=Decimal("1600.00"), payment_account_id=savings.id),
    )
    assert pc1_updated.payment_account_id == savings.id
    assert acc_repo.get_account(u1.id, checking.id).current_balance == Decimal("1000.00")  # type: ignore[union-attr]
    assert acc_repo.get_account(u1.id, savings.id).current_balance == Decimal("1800.00")  # type: ignore[union-attr]

    # Reject cross-tenant account on update without mutating existing account balance
    with pytest.raises(NotFoundError):
        svc.update_paycheck(
            u1.id,
            u1.id,
            pc1.id,
            PaycheckUpdate(payment_account_id=other_acc.id),
        )
    assert acc_repo.get_account(u1.id, savings.id).current_balance == Decimal("1800.00")  # type: ignore[union-attr]

    # 4. Deleting paycheck reverses its deposit from target account
    svc.delete_paycheck(u1.id, u1.id, pc1.id)
    assert acc_repo.get_account(u1.id, savings.id).current_balance == Decimal("200.00")  # type: ignore[union-attr]

    # 5. Gig jobs: inherit default, normalize FX to base_currency_amount, edit & delete reconcile
    gig_src = svc.create_source(
        u1.id,
        u1.id,
        IncomeSourceCreate(
            name="Side Gigs",
            pay_structure="gig_bit_work",
            projection_mode="monthly_actuals",
            payment_account_id=savings.id,
        ),
    )
    gig = svc.record_gig_job(
        u1.id,
        u1.id,
        GigJobCreate(
            income_source_id=gig_src.id,
            job_date=date(2026, 11, 10),
            label="Consulting",
            net_amount=Decimal("100.00"),
            currency="USD",
            fx_rate_to_base=Decimal("1.35"),
        ),
    )
    assert gig.payment_account_id == savings.id
    assert acc_repo.get_account(u1.id, savings.id).current_balance == Decimal("335.00")  # type: ignore[union-attr]

    # Edit gig job to move to checking with new amount
    gig_upd = svc.update_gig_job(
        u1.id,
        u1.id,
        gig.id,
        GigJobUpdate(net_amount=Decimal("200.00"), payment_account_id=checking.id),
    )
    assert gig_upd.payment_account_id == checking.id
    assert acc_repo.get_account(u1.id, savings.id).current_balance == Decimal("200.00")  # type: ignore[union-attr]
    assert acc_repo.get_account(u1.id, checking.id).current_balance == Decimal("1200.00")  # type: ignore[union-attr]

    # Update source default account (and clear to None)
    src_upd = svc.update_source(
        u1.id, u1.id, gig_src.id, IncomeSourceUpdate(payment_account_id=None)
    )
    assert src_upd.payment_account_id is None

    # Deleting source reverses balances of cascade-deleted entries
    svc.delete_source(u1.id, u1.id, gig_src.id)
    assert acc_repo.get_account(u1.id, checking.id).current_balance == Decimal("1000.00")  # type: ignore[union-attr]
