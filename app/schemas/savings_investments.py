"""
Purpose: Define Pydantic v2 schemas for savings goals, surplus allocation, investments, and net worth.
Role: schema
Patterns: none
Tests: tests/test_investment_service.py
Invariants: All amounts, returns, and growth curves use Decimal; asset classes match the 7 supported types.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.utils.date_validation import ValidatedDate

GoalType = Literal["prudent_reserve", "sinking_fund", "custom"]
GoalStatus = Literal["active", "completed", "paused"]
AssetClass = Literal[
    "mutual_fund",
    "stock",
    "etf",
    "bond",
    "gic_cd",
    "retirement_account",
    "other",
]
CompoundingFrequency = Literal["monthly", "quarterly", "annually"]


class SavingsGoalCreate(BaseModel):
    """Payload to define a savings goal (Prudent Reserve, sinking fund, or custom)."""

    name: str = Field(min_length=1, max_length=120)
    goal_type: GoalType = "prudent_reserve"
    target_amount: Decimal = Field(gt=Decimal("0"))
    current_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    target_date: ValidatedDate | None = None
    priority_order: int = Field(default=1, ge=1)
    linked_category_id: str | None = None


class SavingsGoalUpdate(BaseModel):
    """Partial update payload for an existing savings goal."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    goal_type: GoalType | None = None
    target_amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    current_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    target_date: ValidatedDate | None = None
    priority_order: int | None = Field(default=None, ge=1)
    status: GoalStatus | None = None


class SavingsContributionCreate(BaseModel):
    """Payload to record a deposit (positive) or withdrawal (negative) toward a savings goal."""

    amount: Decimal
    contributed_at: ValidatedDate
    transaction_id: str | None = None
    notes: str = ""


class SavingsContributionRead(BaseModel):
    """Serialized savings contribution record."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    goal_id: str
    transaction_id: str | None
    contributed_at: date
    amount: Decimal
    notes: str


class SavingsGoalRead(BaseModel):
    """Savings goal enriched with live progress percentage, remaining balance, and required monthly rate."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    linked_category_id: str | None
    name: str
    goal_type: GoalType
    target_amount: Decimal
    current_amount: Decimal
    target_date: date | None
    priority_order: int
    status: GoalStatus
    percent_funded: Decimal
    remaining_amount: Decimal
    required_monthly_savings: Decimal | None
    created_at: datetime


class SurplusAllocationRequest(BaseModel):
    """Rule-based partitioning of Spending Plan unallocated surplus across savings, investments, and debt."""

    month_year: str = Field(pattern=r"^\d{4}-\d{2}$")
    savings_pct: Decimal = Field(default=Decimal("50"), ge=Decimal("0"), le=Decimal("100"))
    investment_pct: Decimal = Field(default=Decimal("20"), ge=Decimal("0"), le=Decimal("100"))
    extra_debt_pct: Decimal = Field(default=Decimal("30"), ge=Decimal("0"), le=Decimal("100"))


class SurplusAllocationPlan(BaseModel):
    """Non-double-counted partition of available Spending Plan surplus."""

    month_year: str
    available_surplus: Decimal
    to_savings_goals: Decimal
    to_investments: Decimal
    to_extra_debt_payment: Decimal
    unassigned_remainder: Decimal
    goal_allocations: list[dict[str, str]]


class InvestmentHoldingCreate(BaseModel):
    """Payload to register an investment account or holding."""

    account_name: str = Field(min_length=1, max_length=120)
    asset_class: AssetClass
    ticker_or_label: str = Field(min_length=1, max_length=80)
    current_value: Decimal = Field(ge=Decimal("0"))
    expected_annual_return_pct: Decimal = Field(ge=Decimal("-50"), le=Decimal("100"))
    monthly_contribution: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    currency: str = Field(default="CAD", min_length=3, max_length=8)
    compounding_frequency: CompoundingFrequency = "monthly"
    linked_category_id: str | None = None


class InvestmentHoldingUpdate(BaseModel):
    """Partial update payload for an existing investment holding."""

    account_name: str | None = Field(default=None, min_length=1, max_length=120)
    asset_class: AssetClass | None = None
    ticker_or_label: str | None = Field(default=None, min_length=1, max_length=80)
    current_value: Decimal | None = Field(default=None, ge=Decimal("0"))
    expected_annual_return_pct: Decimal | None = Field(default=None, ge=Decimal("-50"), le=Decimal("100"))
    monthly_contribution: Decimal | None = Field(default=None, ge=Decimal("0"))
    currency: str | None = Field(default=None, min_length=3, max_length=8)
    compounding_frequency: CompoundingFrequency | None = None


class InvestmentHoldingRead(BaseModel):
    """Serialized investment holding record."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    linked_category_id: str | None
    account_name: str
    asset_class: AssetClass
    ticker_or_label: str
    current_value: Decimal
    expected_annual_return_pct: Decimal
    monthly_contribution: Decimal
    currency: str
    compounding_frequency: CompoundingFrequency
    created_at: datetime


class InvestmentSnapshotCreate(BaseModel):
    """Payload to record a historical valuation checkpoint for a holding."""

    recorded_at: ValidatedDate
    value: Decimal = Field(ge=Decimal("0"))
    contribution_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))


class InvestmentSnapshotRead(BaseModel):
    """Serialized investment valuation snapshot."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    holding_id: str
    recorded_at: date
    value: Decimal
    contribution_amount: Decimal


class GrowthPoint(BaseModel):
    """One annual checkpoint on a compound portfolio growth curve."""

    year: int
    total_value: Decimal
    total_principal_contributed: Decimal
    compounded_returns: Decimal


class AssetAllocationSlice(BaseModel):
    """Portfolio allocation share for a single asset class."""

    asset_class: AssetClass
    current_value: Decimal
    allocation_pct: Decimal


class GrowthProjection(BaseModel):
    """Multi-year compound growth projection and asset-class allocation breakdown."""

    years: int
    starting_value: Decimal
    total_monthly_contribution: Decimal
    ending_value: Decimal
    total_principal_contributed: Decimal
    total_compounded_returns: Decimal
    timeline: list[GrowthPoint]
    allocation_by_asset_class: list[AssetAllocationSlice]


class NetWorthSnapshot(BaseModel):
    """Unified net-worth snapshot combining savings, investments, and unsecured debts."""

    total_savings: Decimal
    total_investments: Decimal
    total_assets: Decimal
    total_unsecured_debt: Decimal
    net_worth: Decimal
