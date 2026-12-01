from decimal import Decimal

from app.utils.income_math import (
    compute_effective_hourly_rate,
    forecast_schedule_shortfall,
    normalize_biweekly_net,
    normalize_currency_amount,
    normalize_weekly_net,
)


def test_biweekly_and_weekly_normalization() -> None:
    avg, monthly = normalize_biweekly_net([Decimal("1400.00"), Decimal("1600.00")])
    assert avg == Decimal("1500.00")
    assert monthly == Decimal("3250.00")  # 1500 * 26 / 12

    avg_c, conservative = normalize_biweekly_net(
        [Decimal("1400.00"), Decimal("1600.00")], conservative_two_paycheck=True
    )
    assert avg_c == Decimal("1500.00")
    assert conservative == Decimal("3000.00")

    w_avg, w_month = normalize_weekly_net([Decimal("500.00"), Decimal("700.00")])
    assert w_avg == Decimal("600.00")
    assert w_month == Decimal("2600.00")


def test_hourly_extrapolation_shortfall_and_fx() -> None:
    rate = compute_effective_hourly_rate(
        [(Decimal("400.00"), Decimal("20")), (Decimal("900.00"), Decimal("30"))]
    )
    assert rate == Decimal("26.00")  # 1300 / 50

    weekly, monthly, delta, has_shortfall = forecast_schedule_shortfall(
        effective_hourly_rate=rate,
        scheduled_weekly_hours=Decimal("22"),
        weekly_expense_baseline=Decimal("650.00"),
    )
    assert weekly == Decimal("572.00")
    assert monthly == Decimal("2478.67")
    assert delta == Decimal("-78.00")
    assert has_shortfall is True

    assert normalize_currency_amount(Decimal("100.00"), Decimal("0.74")) == Decimal("74.00")
