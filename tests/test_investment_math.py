from datetime import date
from decimal import Decimal

from app.utils.investment_math import (
    HoldingInput,
    compute_required_monthly_savings,
    partition_surplus,
    project_compound_growth,
)


def test_required_savings_surplus_partition_and_compound_growth() -> None:
    pct, rem, req = compute_required_monthly_savings(
        target_amount=Decimal("6000.00"),
        current_amount=Decimal("1200.00"),
        target_date=date(2027, 11, 1),
        as_of=date(2026, 11, 1),
    )
    assert pct == Decimal("20.00")
    assert rem == Decimal("4800.00")
    assert req == Decimal("400.00")

    s, inv, d, r = partition_surplus(
        Decimal("1000.00"),
        savings_pct=Decimal("50"),
        investment_pct=Decimal("20"),
        extra_debt_pct=Decimal("30"),
    )
    assert (s, inv, d, r) == (Decimal("500.00"), Decimal("200.00"), Decimal("300.00"), Decimal("0.00"))

    timeline, by_class = project_compound_growth(
        [
            HoldingInput("etf", Decimal("10000.00"), Decimal("7.00"), Decimal("250.00"), "monthly"),
            HoldingInput("gic_cd", Decimal("5000.00"), Decimal("4.00"), Decimal("0.00"), "annually"),
        ],
        years=10,
    )
    assert len(timeline) == 10
    assert by_class["etf"] == Decimal("10000.00")
    assert timeline[-1].total_principal_contributed == Decimal("45000.00")
    assert timeline[-1].compounded_returns > Decimal("20000.00")
    assert timeline[-1].total_value == (
        timeline[-1].total_principal_contributed + timeline[-1].compounded_returns
    )
