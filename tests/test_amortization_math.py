from datetime import date
from decimal import Decimal

import pytest

from app.utils.amortization_math import (
    DebtInput,
    simulate_portfolio_rollover,
    simulate_single_debt,
    simulate_what_if_delta,
    solve_target_date_payment,
)
from app.utils.errors import ValidationError


def test_zero_apr_and_negative_amortization_guardrails() -> None:
    zero_apr = DebtInput(
        debt_id="d0",
        creditor_name="0% Medical Plan",
        balance=Decimal("1200.00"),
        apr=Decimal("0.00"),
        min_payment=Decimal("100.00"),
        planned_payment=Decimal("100.00"),
    )
    sim = simulate_single_debt(zero_apr, Decimal("100.00"), start_date=date(2026, 11, 1))
    assert sim.months_to_payoff == 12
    assert sim.total_interest == Decimal("0.00")

    high_apr = DebtInput(
        debt_id="d1",
        creditor_name="Store Card",
        balance=Decimal("10000.00"),
        apr=Decimal("24.00"),  # $200/mo interest
        min_payment=Decimal("150.00"),
        planned_payment=Decimal("150.00"),
    )
    with pytest.raises(ValidationError) as exc_info:
        simulate_single_debt(high_apr, Decimal("200.00"), start_date=date(2026, 11, 1))
    assert exc_info.value.code == "NEGATIVE_AMORTIZATION"


def test_multi_debt_rollover_avalanche_vs_snowball_target_date_and_what_if() -> None:
    debts = [
        DebtInput("cc1", "High APR Card", Decimal("4000.00"), Decimal("24.00"), Decimal("100.00"), Decimal("200.00")),
        DebtInput("cc2", "Small Balance Card", Decimal("1200.00"), Decimal("12.00"), Decimal("40.00"), Decimal("100.00")),
        DebtInput("loc", "Line of Credit", Decimal("5000.00"), Decimal("10.00"), Decimal("100.00"), Decimal("150.00")),
    ]
    start = date(2026, 11, 1)
    avalanche = simulate_portfolio_rollover(debts, Decimal("500.00"), strategy="avalanche", start_date=start)
    snowball = simulate_portfolio_rollover(debts, Decimal("500.00"), strategy="snowball", start_date=start)
    assert avalanche.total_interest < snowball.total_interest
    assert avalanche.schedule[-1].remaining_balance == Decimal("0.00")

    # Portfolio reverse target-date solver (bisection)
    target = date(2028, 11, 1)  # 24 months
    target_months, req_pmt, min_floor, solved_sim = solve_target_date_payment(
        debts, target, strategy="avalanche", start_date=start
    )
    assert target_months == 24
    assert req_pmt >= min_floor
    assert solved_sim.months_to_payoff <= 24

    # What-if +$150 extra monthly payment saves interest and months
    base, extra = simulate_what_if_delta(
        debts, Decimal("450.00"), delta_monthly_payment=Decimal("150.00"), start_date=start
    )
    assert extra.months_to_payoff < base.months_to_payoff
    assert extra.total_interest < base.total_interest

    # What-if +$1000 new charge increases interest and timeline
    base2, charged = simulate_what_if_delta(
        debts,
        Decimal("450.00"),
        delta_new_charge=Decimal("1000.00"),
        target_charge_debt_id="cc1",
        start_date=start,
    )
    assert charged.total_interest > base2.total_interest
    assert charged.first_month_interest > base2.first_month_interest
