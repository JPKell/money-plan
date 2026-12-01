"""
Purpose: Pure Decimal amortization, multi-debt rollover, reverse target-date bisection, and what-if math.
Role: util
Patterns: structured-errors
Tests: tests/test_amortization_math.py
Invariants: Strictly Decimal arithmetic; detects negative amortization and respects min payment floors.
"""

from __future__ import annotations

import calendar
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.utils.errors import ValidationError
from app.utils.income_math import quantize_money

MAX_SIMULATION_MONTHS = 600
HUNDRED = Decimal("100")
TWELVE = Decimal("12")


@dataclass(frozen=True)
class DebtInput:
    """Immutable pure-math representation of one active debt account."""

    debt_id: str
    creditor_name: str
    balance: Decimal
    apr: Decimal
    min_payment: Decimal
    planned_payment: Decimal


@dataclass(frozen=True)
class MonthRow:
    """Single month entry in a simulated payoff schedule."""

    month_index: int
    payment_date: date
    payment_applied: Decimal
    interest_accrued: Decimal
    principal_paid: Decimal
    remaining_balance: Decimal


@dataclass(frozen=True)
class DebtMilestoneResult:
    """Payoff outcome for an individual debt within a simulation."""

    debt_id: str
    creditor_name: str
    months_to_payoff: int
    payoff_date: date
    total_interest: Decimal


@dataclass(frozen=True)
class RolloverSimulationResult:
    """Aggregate output of a single or multi-debt rollover simulation."""

    months_to_payoff: int
    debt_free_date: date
    total_interest: Decimal
    total_paid: Decimal
    first_month_interest: Decimal
    milestones: list[DebtMilestoneResult]
    schedule: list[MonthRow]


def add_months(base: date, months: int) -> date:
    """Advance a calendar date by a whole number of months, clamping end-of-month days."""
    total_months = (base.year * 12 + (base.month - 1)) + months
    year, zero_month = divmod(total_months, 12)
    month = zero_month + 1
    day = min(base.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def months_between(start: date, target: date) -> int:
    """Compute whole months from start to target (rounding partial future months up to at least 1)."""
    if target <= start:
        raise ValidationError(
            "target_date must be strictly in the future.", code="INVALID_TARGET_DATE"
        )
    months = (target.year - start.year) * 12 + (target.month - start.month)
    if target.day > start.day:
        months += 1
    return max(1, months)


def _monthly_rate(apr_percent: Decimal) -> Decimal:
    return apr_percent / HUNDRED / TWELVE


def simulate_single_debt(
    debt: DebtInput,
    monthly_payment: Decimal,
    *,
    start_date: date | None = None,
) -> RolloverSimulationResult:
    """Simulate a single debt's month-by-month amortization with negative-amortization guardrails."""
    return simulate_portfolio_rollover(
        [debt],
        total_monthly_budget=monthly_payment,
        strategy="custom",
        start_date=start_date,
        enforce_min_floor=False,
    )


def _order_debts(debts: Sequence[DebtInput], strategy: str) -> list[DebtInput]:
    items = list(debts)
    if strategy == "avalanche":
        return sorted(items, key=lambda d: (-d.apr, d.balance, d.creditor_name))
    if strategy == "snowball":
        return sorted(items, key=lambda d: (d.balance, -d.apr, d.creditor_name))
    return items


def simulate_portfolio_rollover(
    debts: Sequence[DebtInput],
    total_monthly_budget: Decimal,
    *,
    strategy: str = "avalanche",
    start_date: date | None = None,
    enforce_min_floor: bool = True,
) -> RolloverSimulationResult:
    """Simulate simultaneous multi-debt payoff with automatic rollover of freed payments."""
    active = [d for d in debts if d.balance > Decimal("0")]
    if not active:
        raise ValidationError("At least one active debt with balance > 0 is required.", code="NO_ACTIVE_DEBTS")

    ref_date = start_date or date.today()
    ordered = _order_debts(active, strategy)
    min_floor = quantize_money(sum((d.min_payment for d in ordered), Decimal("0.00")))
    budget = quantize_money(total_monthly_budget)

    if budget <= Decimal("0"):
        raise ValidationError(
            "Monthly debt payment budget must be greater than zero.", code="INVALID_PAYMENT"
        )
    if enforce_min_floor and budget < min_floor:
        raise ValidationError(
            f"Monthly budget ({budget}) is below combined minimum payments ({min_floor}).",
            code="BELOW_MINIMUM_FLOOR",
        )

    # Guardrail against immediate negative amortization across the portfolio
    initial_monthly_interest = sum(
        (quantize_money(d.balance * _monthly_rate(d.apr)) for d in ordered), Decimal("0.00")
    )
    if budget <= initial_monthly_interest:
        raise ValidationError(
            f"Negative amortization: monthly payment ({budget}) does not exceed monthly interest ({initial_monthly_interest}).",
            code="NEGATIVE_AMORTIZATION",
        )

    balances: dict[str, Decimal] = {d.debt_id: quantize_money(d.balance) for d in ordered}
    interest_by_debt: dict[str, Decimal] = {d.debt_id: Decimal("0.00") for d in ordered}
    payoff_month_by_debt: dict[str, int] = {}

    schedule: list[MonthRow] = []
    total_interest = Decimal("0.00")
    total_paid = Decimal("0.00")
    first_month_interest = Decimal("0.00")

    for month_idx in range(1, MAX_SIMULATION_MONTHS + 1):
        live = [d for d in ordered if balances[d.debt_id] > Decimal("0.00")]
        if not live:
            break

        # 1. Accrue monthly interest on each remaining balance
        month_interest = Decimal("0.00")
        interest_this_month: dict[str, Decimal] = {}
        for d in live:
            accrued = quantize_money(balances[d.debt_id] * _monthly_rate(d.apr))
            interest_this_month[d.debt_id] = accrued
            balances[d.debt_id] = quantize_money(balances[d.debt_id] + accrued)
            interest_by_debt[d.debt_id] = quantize_money(interest_by_debt[d.debt_id] + accrued)
            month_interest += accrued

        if month_idx == 1:
            first_month_interest = quantize_money(month_interest)

        remaining_budget = budget
        month_payment = Decimal("0.00")

        # 2. Pay required minimum payments on each live debt first
        for d in live:
            bal = balances[d.debt_id]
            req_min = min(bal, quantize_money(d.min_payment)) if enforce_min_floor else Decimal("0.00")
            pay = min(req_min, remaining_budget)
            balances[d.debt_id] = quantize_money(bal - pay)
            remaining_budget = quantize_money(remaining_budget - pay)
            month_payment += pay

        # 3. Roll all remaining pool (including freed payments of paid-off debts) onto priority targets
        for d in live:
            if remaining_budget <= Decimal("0.00"):
                break
            bal = balances[d.debt_id]
            if bal <= Decimal("0.00"):
                continue
            extra = min(bal, remaining_budget)
            balances[d.debt_id] = quantize_money(bal - extra)
            remaining_budget = quantize_money(remaining_budget - extra)
            month_payment += extra

        # Record any debts reaching $0 this month
        for d in live:
            if balances[d.debt_id] <= Decimal("0.00") and d.debt_id not in payoff_month_by_debt:
                balances[d.debt_id] = Decimal("0.00")
                payoff_month_by_debt[d.debt_id] = month_idx

        total_interest = quantize_money(total_interest + month_interest)
        total_paid = quantize_money(total_paid + month_payment)
        principal_paid = quantize_money(month_payment - month_interest)
        rem_total = quantize_money(sum(balances.values(), Decimal("0.00")))

        schedule.append(
            MonthRow(
                month_index=month_idx,
                payment_date=add_months(ref_date, month_idx),
                payment_applied=quantize_money(month_payment),
                interest_accrued=quantize_money(month_interest),
                principal_paid=principal_paid,
                remaining_balance=rem_total,
            )
        )
        if rem_total <= Decimal("0.00"):
            break
    else:
        raise ValidationError(
            "Debt portfolio does not amortize within 50 years at the specified payment.",
            code="NEGATIVE_AMORTIZATION",
        )

    final_months = len(schedule)
    milestones = [
        DebtMilestoneResult(
            debt_id=d.debt_id,
            creditor_name=d.creditor_name,
            months_to_payoff=payoff_month_by_debt.get(d.debt_id, final_months),
            payoff_date=add_months(ref_date, payoff_month_by_debt.get(d.debt_id, final_months)),
            total_interest=interest_by_debt[d.debt_id],
        )
        for d in ordered
    ]
    return RolloverSimulationResult(
        months_to_payoff=final_months,
        debt_free_date=add_months(ref_date, final_months),
        total_interest=total_interest,
        total_paid=total_paid,
        first_month_interest=first_month_interest,
        milestones=milestones,
        schedule=schedule,
    )


def _closed_form_single_payment(balance: Decimal, apr_percent: Decimal, months: int) -> Decimal:
    """Closed-form PMT = P * r / (1 - (1 + r)^(-n)) or P / n at 0% APR."""
    r = _monthly_rate(apr_percent)
    if r == Decimal("0"):
        return quantize_money(balance / Decimal(months))
    factor = (Decimal("1") + r) ** (-months)
    pmt = balance * r / (Decimal("1") - factor)
    return quantize_money(pmt)


def solve_target_date_payment(
    debts: Sequence[DebtInput],
    target_date: date,
    *,
    strategy: str = "avalanche",
    start_date: date | None = None,
) -> tuple[int, Decimal, Decimal, RolloverSimulationResult]:
    """Solve exact required monthly payment for single or multi-debt portfolio to hit target_date."""
    active = [d for d in debts if d.balance > Decimal("0")]
    if not active:
        raise ValidationError("At least one active debt with balance > 0 is required.", code="NO_ACTIVE_DEBTS")

    ref_date = start_date or date.today()
    target_months = months_between(ref_date, target_date)
    min_floor = quantize_money(sum((d.min_payment for d in active), Decimal("0.00")))

    if len(active) == 1:
        d = active[0]
        closed = _closed_form_single_payment(d.balance, d.apr, target_months)
        candidate = max(closed, min_floor)
        # Ensure exact simulation converges within target_months (bump by 1 cent if rounding short)
        for _ in range(10):
            try:
                sim = simulate_portfolio_rollover(
                    active, candidate, strategy=strategy, start_date=ref_date, enforce_min_floor=True
                )
                if sim.months_to_payoff <= target_months:
                    return target_months, candidate, min_floor, sim
            except ValidationError:
                pass
            candidate = quantize_money(candidate + Decimal("0.01"))

    # Aggregate multi-debt bisection over rollover simulation (to exact cent)
    total_principal = sum((d.balance for d in active), Decimal("0.00"))
    max_interest_month = sum(
        (quantize_money(d.balance * _monthly_rate(d.apr)) for d in active), Decimal("0.00")
    )
    low = max(min_floor, quantize_money(max_interest_month + Decimal("0.01")))
    # Upper bound guaranteed to clear all debts in <= 1 month
    high = quantize_money(total_principal + max_interest_month * Decimal("2") + Decimal("10.00"))

    best_pmt = high
    best_sim = simulate_portfolio_rollover(
        active, high, strategy=strategy, start_date=ref_date, enforce_min_floor=True
    )

    for _ in range(60):
        if high - low <= Decimal("0.01"):
            break
        mid = quantize_money((low + high) / Decimal("2"))
        try:
            sim = simulate_portfolio_rollover(
                active, mid, strategy=strategy, start_date=ref_date, enforce_min_floor=True
            )
            if sim.months_to_payoff <= target_months:
                best_pmt = mid
                best_sim = sim
                high = mid
            else:
                low = mid
        except ValidationError:
            low = mid

    # Final check on low bound if it also meets target_months
    try:
        low_sim = simulate_portfolio_rollover(
            active, low, strategy=strategy, start_date=ref_date, enforce_min_floor=True
        )
        if low_sim.months_to_payoff <= target_months and low < best_pmt:
            best_pmt = low
            best_sim = low_sim
    except ValidationError:
        pass

    return target_months, best_pmt, min_floor, best_sim


def simulate_what_if_delta(
    debts: Sequence[DebtInput],
    baseline_budget: Decimal,
    *,
    delta_monthly_payment: Decimal = Decimal("0.00"),
    delta_new_charge: Decimal = Decimal("0.00"),
    target_charge_debt_id: str | None = None,
    strategy: str = "avalanche",
    start_date: date | None = None,
) -> tuple[RolloverSimulationResult, RolloverSimulationResult]:
    """Compare baseline payoff simulation against a hypothetical +ΔPMT or +ΔP scenario."""
    ref_date = start_date or date.today()
    baseline = simulate_portfolio_rollover(
        debts, baseline_budget, strategy=strategy, start_date=ref_date
    )

    adjusted_debts: list[DebtInput] = []
    charge_applied = False
    for idx, d in enumerate(debts):
        add_bal = Decimal("0.00")
        if delta_new_charge > Decimal("0") and not charge_applied and (
            (target_charge_debt_id and d.debt_id == target_charge_debt_id)
            or (target_charge_debt_id is None and idx == 0)
        ):
            add_bal = delta_new_charge
            charge_applied = True
        adjusted_debts.append(
            DebtInput(
                debt_id=d.debt_id,
                creditor_name=d.creditor_name,
                balance=quantize_money(d.balance + add_bal),
                apr=d.apr,
                min_payment=d.min_payment,
                planned_payment=d.planned_payment,
            )
        )

    adjusted_budget = quantize_money(baseline_budget + delta_monthly_payment)
    adjusted = simulate_portfolio_rollover(
        adjusted_debts, adjusted_budget, strategy=strategy, start_date=ref_date
    )
    return baseline, adjusted
