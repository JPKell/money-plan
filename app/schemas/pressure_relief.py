"""
Purpose: Define Pydantic v2 schemas for unsecured debts, updates, payments, solvency, amortization, target dates, and PRG export.
Role: schema
Patterns: none
Tests: tests/test_debt_service.py
Invariants: All financial balances, APRs (percent, e.g. 19.99), and payments use Decimal.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.account import PaymentMethod
from app.utils.date_validation import ValidatedDate

DebtType = Literal["credit_card", "line_of_credit", "personal_loan", "medical", "tax", "other"]
DebtStatus = Literal["active", "paid_off", "closed"]
RolloverStrategy = Literal["avalanche", "snowball", "custom"]


class DebtCreate(BaseModel):
    """Payload to record an unsecured debt obligation (planned_payment may be below min_payment)."""

    creditor_name: str = Field(min_length=1, max_length=120)
    debt_type: DebtType = "credit_card"
    balance: Decimal = Field(ge=Decimal("0"))
    apr: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"), le=Decimal("100"))
    min_payment: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    planned_payment: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    target_payoff_date: ValidatedDate | None = None
    payment_account_id: str | None = None


class DebtUpdate(BaseModel):
    """Partial update payload to edit an existing unsecured debt's balance, terms, or status."""

    creditor_name: str | None = Field(default=None, min_length=1, max_length=120)
    debt_type: DebtType | None = None
    balance: Decimal | None = Field(default=None, ge=Decimal("0"))
    apr: Decimal | None = Field(default=None, ge=Decimal("0"), le=Decimal("100"))
    min_payment: Decimal | None = Field(default=None, ge=Decimal("0"))
    planned_payment: Decimal | None = Field(default=None, ge=Decimal("0"))
    target_payoff_date: ValidatedDate | None = None
    status: DebtStatus | None = None
    payment_account_id: str | None = None


class DebtPaymentCreate(BaseModel):
    """Payload to record a payment against a debt, reducing its balance and logging a transaction."""

    amount: Decimal = Field(gt=Decimal("0"))
    payment_date: ValidatedDate | None = None
    payment_method: PaymentMethod = "bank_transfer"
    payment_account_id: str | None = None
    notes: str = Field(default="", max_length=500)


class DebtInterestCreate(BaseModel):
    """Payload to add an interest charge to a debt (omitting amount calculates one month from APR)."""

    amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    charge_date: ValidatedDate | None = None
    notes: str = Field(default="", max_length=500)


class DebtRead(BaseModel):
    """Serialized debt ledger record."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    payment_account_id: str | None = None
    creditor_name: str
    debt_type: DebtType
    balance: Decimal
    apr: Decimal
    min_payment: Decimal
    planned_payment: Decimal
    target_payoff_date: date | None
    status: DebtStatus
    created_at: datetime


class DebtPaymentRead(BaseModel):
    """Result of recording a payment against a debt account."""

    debt: DebtRead
    transaction_id: str
    amount_paid: Decimal
    payment_date: date
    previous_balance: Decimal
    new_balance: Decimal


class DebtInterestRead(BaseModel):
    """Result of adding an interest charge to a debt account."""

    debt: DebtRead
    transaction_id: str
    interest_added: Decimal
    charge_date: date
    previous_balance: Decimal
    new_balance: Decimal


class AmortizationStep(BaseModel):
    """One month in an amortization or multi-debt rollover schedule."""

    month_index: int
    payment_date: date
    payment_applied: Decimal
    interest_accrued: Decimal
    principal_paid: Decimal
    remaining_balance: Decimal


class DebtPayoffMilestone(BaseModel):
    """Individual debt payoff outcome within a portfolio rollover simulation."""

    debt_id: str
    creditor_name: str
    months_to_payoff: int
    payoff_date: date
    total_interest: Decimal


class AmortizationSchedule(BaseModel):
    """Complete single-account or multi-debt portfolio payoff projection."""

    strategy: RolloverStrategy
    monthly_budget: Decimal
    months_to_payoff: int
    debt_free_date: date
    total_interest: Decimal
    total_paid: Decimal
    first_month_interest: Decimal
    debt_milestones: list[DebtPayoffMilestone]
    schedule: list[AmortizationStep]


class TargetDateRequest(BaseModel):
    """Request to solve required monthly payment for a target payoff date (single or portfolio)."""

    target_date: ValidatedDate
    debt_id: str | None = None
    strategy: RolloverStrategy = "avalanche"
    month_year: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}$")


class TargetDateSolution(BaseModel):
    """Solved required monthly payment and feasibility against Spending Plan solvency margin."""

    target_date: date
    target_months: int
    required_monthly_payment: Decimal
    minimum_payment_floor: Decimal
    projected_total_interest: Decimal
    solvency_margin: Decimal | None = None
    is_feasible: bool | None = None
    shortfall_to_goal: Decimal | None = None


class WhatIfDeltaRequest(BaseModel):
    """Request for hypothetical extra monthly payment (+delta_pmt) or new charge (+delta_balance)."""

    debt_id: str | None = None
    strategy: RolloverStrategy = "avalanche"
    delta_monthly_payment: Decimal = Decimal("0.00")
    delta_new_charge: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    target_charge_debt_id: str | None = None


class WhatIfDeltaResult(BaseModel):
    """Comparison of baseline vs hypothetical debt payoff scenario."""

    baseline_months: int
    adjusted_months: int
    months_delta: int
    baseline_total_interest: Decimal
    adjusted_total_interest: Decimal
    lifetime_interest_delta: Decimal
    first_month_interest_delta: Decimal
    baseline_debt_free_date: date
    adjusted_debt_free_date: date


class SolvencySummary(BaseModel):
    """Solvency evaluation combining normalized income, fixed essentials, and debt obligations."""

    month_year: str
    monthly_net_income: Decimal
    fixed_essentials: Decimal
    total_debt_balance: Decimal
    total_min_debt_payments: Decimal
    total_planned_debt_payments: Decimal
    net_monthly_margin: Decimal
    debt_to_income_ratio: Decimal


class PrgExportResponse(BaseModel):
    """Read-only Pressure Relief Group summary document in Markdown."""

    month_year: str
    markdown: str
    solvency: SolvencySummary
