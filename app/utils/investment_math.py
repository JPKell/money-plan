"""
Purpose: Pure Decimal math for savings progress, surplus partitioning, and compound investment growth.
Role: util
Patterns: none
Tests: tests/test_investment_math.py
Invariants: Strictly Decimal arithmetic; surplus partitioning never exceeds available surplus.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.utils.amortization_math import months_between
from app.utils.income_math import quantize_money

HUNDRED = Decimal("100")
TWELVE = Decimal("12")


@dataclass(frozen=True)
class HoldingInput:
    """Immutable pure-math representation of an investment holding."""

    asset_class: str
    current_value: Decimal
    expected_annual_return_pct: Decimal
    monthly_contribution: Decimal
    compounding_frequency: str = "monthly"


@dataclass(frozen=True)
class YearlyGrowthRow:
    """Single annual point on a portfolio compound growth time series."""

    year: int
    total_value: Decimal
    total_principal_contributed: Decimal
    compounded_returns: Decimal


def compute_required_monthly_savings(
    *,
    target_amount: Decimal,
    current_amount: Decimal,
    target_date: date | None,
    as_of: date | None = None,
) -> tuple[Decimal, Decimal, Decimal | None]:
    """Compute (percent_funded, remaining_amount, required_monthly_savings)."""
    remaining = quantize_money(max(Decimal("0.00"), target_amount - current_amount))
    pct = (
        quantize_money((current_amount / target_amount) * HUNDRED)
        if target_amount > Decimal("0")
        else Decimal("100.00")
    )
    if target_date is None or remaining <= Decimal("0.00"):
        return pct, remaining, Decimal("0.00") if remaining <= Decimal("0.00") else None
    ref = as_of or date.today()
    if target_date <= ref:
        return pct, remaining, remaining
    rem_months = months_between(ref, target_date)
    req_monthly = quantize_money(remaining / Decimal(rem_months))
    return pct, remaining, req_monthly


def partition_surplus(
    available_surplus: Decimal,
    *,
    savings_pct: Decimal,
    investment_pct: Decimal,
    extra_debt_pct: Decimal,
) -> tuple[Decimal, Decimal, Decimal, Decimal]:
    """Split positive surplus across savings, investments, and extra debt without double-counting."""
    if available_surplus <= Decimal("0.00"):
        zero = Decimal("0.00")
        return zero, zero, zero, zero
    to_savings = quantize_money(available_surplus * savings_pct / HUNDRED)
    to_invest = quantize_money(available_surplus * investment_pct / HUNDRED)
    to_debt = quantize_money(available_surplus * extra_debt_pct / HUNDRED)
    assigned = to_savings + to_invest + to_debt
    if assigned > available_surplus:
        # Clamp rounding overflow from the largest bucket so total never exceeds available_surplus
        overflow = assigned - available_surplus
        to_debt = quantize_money(max(Decimal("0.00"), to_debt - overflow))
        assigned = to_savings + to_invest + to_debt
    remainder = quantize_money(max(Decimal("0.00"), available_surplus - assigned))
    return to_savings, to_invest, to_debt, remainder


def project_compound_growth(
    holdings: Sequence[HoldingInput],
    *,
    years: int,
) -> tuple[list[YearlyGrowthRow], dict[str, Decimal]]:
    """Compute Decimal-accurate multi-year compound portfolio growth with monthly contributions."""
    if years < 1 or years > 50:
        raise ValueError("years must be between 1 and 50.")

    values = [quantize_money(h.current_value) for h in holdings]
    starting_principal = sum(values, Decimal("0.00"))
    cumulative_principal = starting_principal

    # Compute current allocation totals by asset class
    by_class: dict[str, Decimal] = {}
    for h in holdings:
        by_class[h.asset_class] = quantize_money(
            by_class.get(h.asset_class, Decimal("0.00")) + h.current_value
        )

    timeline: list[YearlyGrowthRow] = []
    for yr in range(1, years + 1):
        for month_in_year in range(1, 13):
            for idx, h in enumerate(holdings):
                contrib = quantize_money(h.monthly_contribution)
                values[idx] += contrib
                cumulative_principal += contrib
                annual_rate = h.expected_annual_return_pct / HUNDRED
                freq = h.compounding_frequency
                if freq == "annually":
                    if month_in_year == 12:
                        values[idx] = values[idx] * (Decimal("1") + annual_rate)
                elif freq == "quarterly":
                    if month_in_year in (3, 6, 9, 12):
                        values[idx] = values[idx] * (Decimal("1") + annual_rate / Decimal("4"))
                else:  # monthly
                    values[idx] = values[idx] * (Decimal("1") + annual_rate / TWELVE)
        total_val = quantize_money(sum(values, Decimal("0.00")))
        total_prin = quantize_money(cumulative_principal)
        returns = quantize_money(total_val - total_prin)
        timeline.append(
            YearlyGrowthRow(
                year=yr,
                total_value=total_val,
                total_principal_contributed=total_prin,
                compounded_returns=returns,
            )
        )
    return timeline, by_class
