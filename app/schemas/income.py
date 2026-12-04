"""
Purpose: Define Pydantic v2 schemas for flexible income streams, paychecks, gig jobs, and cash flow.
Role: schema
Patterns: none
Tests: tests/test_income_service.py
Invariants: Monetary and hour fields use Decimal; enums enforce supported pay structures and modes.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.utils.date_validation import ValidatedDate

PayStructure = Literal[
    "fixed_monthly",
    "biweekly_variable",
    "weekly_variable",
    "hourly_variable",
    "gig_bit_work",
]
ProjectionMode = Literal[
    "rolling_average",
    "conservative_two_paycheck",
    "hourly_extrapolation",
    "monthly_actuals",
]


class IncomeSourceCreate(BaseModel):
    """Payload to register a per-user income source."""

    name: str = Field(min_length=1, max_length=120)
    pay_structure: PayStructure
    fixed_monthly_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    target_weekly_hours: Decimal | None = Field(default=None, ge=Decimal("0"))
    lookback_days: int = Field(default=90, ge=7, le=365)
    projection_mode: ProjectionMode = "rolling_average"
    payment_account_id: str | None = None
    is_active: bool = True


class IncomeSourceUpdate(BaseModel):
    """Partial update payload for an existing income source."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    pay_structure: PayStructure | None = None
    fixed_monthly_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    target_weekly_hours: Decimal | None = Field(default=None, ge=Decimal("0"))
    lookback_days: int | None = Field(default=None, ge=7, le=365)
    projection_mode: ProjectionMode | None = None
    payment_account_id: str | None = None
    is_active: bool | None = None


class IncomeSourceRead(BaseModel):
    """Serialized income stream configuration."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    name: str
    pay_structure: PayStructure
    fixed_monthly_amount: Decimal | None
    target_weekly_hours: Decimal | None
    lookback_days: int
    projection_mode: ProjectionMode
    payment_account_id: str | None = None
    is_active: bool
    created_at: datetime


class PaycheckCreate(BaseModel):
    """Payload to record a historical paycheck (only net_amount is strictly required)."""

    income_source_id: str | None = None
    payment_account_id: str | None = None
    pay_date: ValidatedDate | None = None
    net_amount: Decimal = Field(gt=Decimal("0"))
    gross_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    hours_worked: Decimal | None = Field(default=None, gt=Decimal("0"))


class PaycheckUpdate(BaseModel):
    """Partial update payload for an existing paycheck record."""

    income_source_id: str | None = None
    payment_account_id: str | None = None
    pay_date: ValidatedDate | None = None
    net_amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    gross_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    hours_worked: Decimal | None = Field(default=None, gt=Decimal("0"))


class PaycheckRead(BaseModel):
    """Serialized paycheck ledger record."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    income_source_id: str
    payment_account_id: str | None = None
    pay_date: date
    net_amount: Decimal
    gross_amount: Decimal | None
    hours_worked: Decimal | None


class GigJobCreate(BaseModel):
    """Payload to record an individual gig or bit-work job (only net_amount is strictly required)."""

    income_source_id: str | None = None
    payment_account_id: str | None = None
    job_date: ValidatedDate | None = None
    label: str = Field(default="Gig / Bit Work", max_length=160)
    hourly_rate: Decimal | None = Field(default=None, ge=Decimal("0"))
    hours_worked: Decimal | None = Field(default=None, gt=Decimal("0"))
    net_amount: Decimal = Field(gt=Decimal("0"))
    currency: str = Field(default="CAD", min_length=3, max_length=8)
    fx_rate_to_base: Decimal = Field(default=Decimal("1.0000"), gt=Decimal("0"))


class GigJobUpdate(BaseModel):
    """Partial update payload for an existing gig or bit-work job record."""

    income_source_id: str | None = None
    payment_account_id: str | None = None
    job_date: ValidatedDate | None = None
    label: str | None = Field(default=None, max_length=160)
    hourly_rate: Decimal | None = Field(default=None, ge=Decimal("0"))
    hours_worked: Decimal | None = Field(default=None, gt=Decimal("0"))
    net_amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    currency: str | None = Field(default=None, min_length=3, max_length=8)
    fx_rate_to_base: Decimal | None = Field(default=None, gt=Decimal("0"))


class GigJobRead(BaseModel):
    """Serialized gig/bit-work job record."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    income_source_id: str
    payment_account_id: str | None = None
    job_date: date
    label: str
    hourly_rate: Decimal | None
    hours_worked: Decimal | None
    net_amount: Decimal
    currency: str
    base_currency_amount: Decimal


class ShortfallForecastRequest(BaseModel):
    """Input for schedule-based weekly/monthly shortfall forecasting."""

    income_source_id: str
    scheduled_weekly_hours: Decimal = Field(ge=Decimal("0"))
    weekly_expense_baseline: Decimal = Field(ge=Decimal("0"))


class ShortfallForecastResponse(BaseModel):
    """Projected earnings and shortfall alert for an upcoming work schedule."""

    effective_hourly_take_home_rate: Decimal
    projected_weekly_pay: Decimal
    projected_monthly_pay: Decimal
    weekly_expense_baseline: Decimal
    weekly_surplus_or_shortfall: Decimal
    has_shortfall: bool


class IncomeStreamSummary(BaseModel):
    """Normalized monthly projection for one active income source."""

    source_id: str
    name: str
    pay_structure: PayStructure
    projection_mode: ProjectionMode
    normalized_monthly_net: Decimal
    average_net_paycheck: Decimal | None = None
    rolling_average_monthly: Decimal = Decimal("0.00")
    rolling_average_per_deposit: Decimal | None = None
    last_pay_date: date | None = None
    effective_hourly_rate: Decimal | None = None
    actual_month_total: Decimal


class MonthlyCashFlowSummary(BaseModel):
    """Unified monthly cash-flow picture pairing normalized/actual income with expenses."""

    month_year: str
    normalized_monthly_net_income: Decimal
    actual_monthly_income: Decimal
    total_monthly_expenses: Decimal
    net_monthly_cash_flow: Decimal
    effective_hourly_take_home_rate: Decimal | None
    streams: list[IncomeStreamSummary]
