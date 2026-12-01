"""
Purpose: Pure Decimal financial math for paycheck averaging, hourly rates, gig rollups, and shortfalls.
Role: util
Patterns: none
Tests: tests/test_income_math.py
Invariants: Pure stateless Decimal calculations rounded to 2 decimal places (HALF_UP); zero I/O.
"""

from __future__ import annotations

from collections.abc import Sequence
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")
WEEKS_PER_MONTH = Decimal("52") / Decimal("12")
BIWEEKS_PER_MONTH = Decimal("26") / Decimal("12")


def quantize_money(value: Decimal) -> Decimal:
    """Round a Decimal monetary figure to standard 2 decimal places using HALF_UP."""
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def normalize_biweekly_net(
    net_amounts: Sequence[Decimal],
    *,
    conservative_two_paycheck: bool = False,
) -> tuple[Decimal, Decimal]:
    """Compute (average_net_paycheck, normalized_monthly_net) from biweekly paychecks."""
    if not net_amounts:
        return Decimal("0.00"), Decimal("0.00")
    total = sum(net_amounts, Decimal("0"))
    avg = total / Decimal(len(net_amounts))
    multiplier = Decimal("2") if conservative_two_paycheck else BIWEEKS_PER_MONTH
    return quantize_money(avg), quantize_money(avg * multiplier)


def normalize_weekly_net(
    net_amounts: Sequence[Decimal],
    *,
    conservative_four_paycheck: bool = False,
) -> tuple[Decimal, Decimal]:
    """Compute (average_net_paycheck, normalized_monthly_net) from weekly paychecks."""
    if not net_amounts:
        return Decimal("0.00"), Decimal("0.00")
    total = sum(net_amounts, Decimal("0"))
    avg = total / Decimal(len(net_amounts))
    multiplier = Decimal("4") if conservative_four_paycheck else WEEKS_PER_MONTH
    return quantize_money(avg), quantize_money(avg * multiplier)


def compute_effective_hourly_rate(
    entries: Sequence[tuple[Decimal, Decimal | None]],
) -> Decimal | None:
    """Compute weighted SUM(net_amount) / SUM(hours_worked) across records with positive hours."""
    total_net = Decimal("0")
    total_hours = Decimal("0")
    for net, hours in entries:
        if hours is not None and hours > Decimal("0"):
            total_net += net
            total_hours += hours
    if total_hours <= Decimal("0"):
        return None
    return quantize_money(total_net / total_hours)


def forecast_schedule_shortfall(
    *,
    effective_hourly_rate: Decimal,
    scheduled_weekly_hours: Decimal,
    weekly_expense_baseline: Decimal,
) -> tuple[Decimal, Decimal, Decimal, bool]:
    """Project weekly/monthly pay from scheduled hours and flag any weekly expense shortfall."""
    projected_weekly = quantize_money(effective_hourly_rate * scheduled_weekly_hours)
    projected_monthly = quantize_money(projected_weekly * WEEKS_PER_MONTH)
    delta = quantize_money(projected_weekly - weekly_expense_baseline)
    return projected_weekly, projected_monthly, delta, delta < Decimal("0")


def normalize_currency_amount(net_amount: Decimal, fx_rate_to_base: Decimal) -> Decimal:
    """Convert a foreign-currency job net amount into the user's base currency."""
    return quantize_money(net_amount * fx_rate_to_base)
