"""
Purpose: Define all SQLAlchemy 2.0 relational models for the multi-user Money Plan schema.
Role: repository
Patterns: repository-pattern
Tests: tests/test_health.py
Invariants: All monetary columns use NUMERIC/Decimal; every tenant table indexes user_id with UUID PKs.
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


def _new_uuid() -> str:
    return str(uuid.uuid4())


def _utcnow() -> datetime:
    return datetime.now(UTC)


class TimestampMixin:
    """Shared UUID primary key and UTC created_at/updated_at columns."""

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )


class User(TimestampMixin, Base):
    """Core user identity with role (`member`, `sponsee`, `sponsor`), currency, and timezone."""

    __tablename__ = "users"

    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(32), default="member", nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="CAD", nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    theme: Mapped[str] = mapped_column(String(32), default="slate", nullable=False)
    color_mode: Mapped[str] = mapped_column(String(16), default="light", nullable=False)


class SponsorLink(TimestampMixin, Base):
    """Delegated read-only sponsor/sponsee link with granular sponsee permission flags."""

    __tablename__ = "sponsor_links"
    __table_args__ = (
        UniqueConstraint("sponsor_id", "sponsee_id", name="uq_sponsor_sponsee"),
    )

    sponsor_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=True
    )
    sponsee_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    invite_token: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)
    invite_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)
    share_abstinence: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    share_spending_summary: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    share_triggers: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    share_prg: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class IncomeSource(TimestampMixin, Base):
    """Configured per-user income stream across fixed, variable paycheck, hourly, or gig structures."""

    __tablename__ = "income_sources"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    payment_account_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("payment_accounts.id", ondelete="SET NULL"), index=True, nullable=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    pay_structure: Mapped[str] = mapped_column(String(32), nullable=False)
    fixed_monthly_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    target_weekly_hours: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    lookback_days: Mapped[int] = mapped_column(Integer, default=90, nullable=False)
    projection_mode: Mapped[str] = mapped_column(
        String(32), default="rolling_average", nullable=False
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class PaycheckRecord(TimestampMixin, Base):
    """Historical paycheck ledger entry for rolling averages and effective hourly rate math."""

    __tablename__ = "paycheck_records"
    __table_args__ = (Index("ix_paycheck_source_date", "income_source_id", "pay_date"),)

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    income_source_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("income_sources.id", ondelete="CASCADE"), nullable=False
    )
    payment_account_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("payment_accounts.id", ondelete="SET NULL"), index=True, nullable=True
    )
    pay_date: Mapped[date] = mapped_column(Date, nullable=False)
    net_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    gross_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    hours_worked: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)


class GigJob(TimestampMixin, Base):
    """Individual gig or bit-work job entry with multi-rate and base-currency normalization."""

    __tablename__ = "gig_jobs"
    __table_args__ = (Index("ix_gig_user_date", "user_id", "job_date"),)

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    income_source_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("income_sources.id", ondelete="CASCADE"), nullable=False
    )
    payment_account_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("payment_accounts.id", ondelete="SET NULL"), index=True, nullable=True
    )
    job_date: Mapped[date] = mapped_column(Date, nullable=False)
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    hourly_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    hours_worked: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    net_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="CAD", nullable=False)
    base_currency_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)


class SpendingPlan(TimestampMixin, Base):
    """Monthly spending plan snapshot pairing normalized income with daily/weekly limits."""

    __tablename__ = "spending_plans"
    __table_args__ = (UniqueConstraint("user_id", "month_year", name="uq_plan_user_month"),)

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    month_year: Mapped[str] = mapped_column(String(7), nullable=False)
    computed_monthly_net_income: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), default=Decimal("0.00"), nullable=False
    )
    income_override_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    daily_limit: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    weekly_limit: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)


class BudgetCategory(TimestampMixin, Base):
    """Customizable budget category supporting hierarchy, ordering, and soft-archiving."""

    __tablename__ = "budget_categories"

    plan_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("spending_plans.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    parent_category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("budget_categories.id", ondelete="SET NULL"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    type: Mapped[str] = mapped_column(String(32), nullable=False)
    planned_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), default=Decimal("0.00"), nullable=False
    )
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_system_template: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class Receipt(TimestampMixin, Base):
    """Uploaded receipt record holding raw AI extraction JSON and confirmation state."""

    __tablename__ = "receipts"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    file_path: Mapped[str] = mapped_column(String(512), nullable=False)
    raw_ocr_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    extraction_status: Mapped[str] = mapped_column(
        String(32), default="pending_confirmation", nullable=False
    )
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PaymentAccount(TimestampMixin, Base):
    """User-owned bank account, debit card, credit card, cash wallet, or payment method source."""

    __tablename__ = "payment_accounts"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    account_type: Mapped[str] = mapped_column(String(32), default="checking", nullable=False)
    institution: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    last_four: Mapped[str] = mapped_column(String(4), default="", nullable=False)
    current_balance: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), default=Decimal("0.00"), nullable=False
    )
    credit_limit: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    currency: Mapped[str] = mapped_column(String(8), default="CAD", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class Transaction(TimestampMixin, Base):
    """Financial ledger entry scoped by user and linked to a budget category, payment account, and optional receipt."""

    __tablename__ = "transactions"
    __table_args__ = (Index("ix_transactions_user_date", "user_id", "date"),)

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("budget_categories.id", ondelete="SET NULL"), nullable=True
    )
    payment_account_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("payment_accounts.id", ondelete="SET NULL"), index=True, nullable=True
    )
    debt_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("debts.id", ondelete="SET NULL"), index=True, nullable=True
    )
    receipt_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("receipts.id", ondelete="SET NULL"), nullable=True
    )
    date: Mapped[date] = mapped_column(Date, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    merchant: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    payment_method: Mapped[str] = mapped_column(String(32), default="debit", nullable=False)
    transaction_kind: Mapped[str] = mapped_column(String(24), default="expense", nullable=False)
    is_unsecured_debt: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class Debt(TimestampMixin, Base):
    """Unsecured debt obligation for solvency, amortization, and reverse target-date solving."""

    __tablename__ = "debts"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    payment_account_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("payment_accounts.id", ondelete="SET NULL"), index=True, nullable=True
    )
    creditor_name: Mapped[str] = mapped_column(String(120), nullable=False)
    debt_type: Mapped[str] = mapped_column(String(32), default="credit_card", nullable=False)
    balance: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    apr: Mapped[Decimal] = mapped_column(Numeric(8, 4), nullable=False)
    min_payment: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    planned_payment: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    target_payoff_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False)


class SavingsGoal(TimestampMixin, Base):
    """Concrete savings target such as a Prudent Reserve, sinking funds, or custom milestones."""

    __tablename__ = "savings_goals"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    linked_category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("budget_categories.id", ondelete="SET NULL"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    goal_type: Mapped[str] = mapped_column(String(32), default="prudent_reserve", nullable=False)
    target_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    current_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), default=Decimal("0.00"), nullable=False
    )
    target_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    priority_order: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False)


class SavingsContribution(TimestampMixin, Base):
    """Deposit or withdrawal ledger record tied to a savings goal."""

    __tablename__ = "savings_contributions"
    __table_args__ = (Index("ix_savings_contrib_goal_date", "goal_id", "contributed_at"),)

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    goal_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("savings_goals.id", ondelete="CASCADE"), nullable=False
    )
    transaction_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True
    )
    contributed_at: Mapped[date] = mapped_column(Date, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class InvestmentHolding(TimestampMixin, Base):
    """Long-term investment holding tracked for compound growth and net-worth reporting."""

    __tablename__ = "investment_holdings"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    linked_category_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("budget_categories.id", ondelete="SET NULL"), nullable=True
    )
    account_name: Mapped[str] = mapped_column(String(120), nullable=False)
    asset_class: Mapped[str] = mapped_column(String(32), nullable=False)
    ticker_or_label: Mapped[str] = mapped_column(String(80), nullable=False)
    current_value: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    expected_annual_return_pct: Mapped[Decimal] = mapped_column(Numeric(8, 4), nullable=False)
    monthly_contribution: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), default=Decimal("0.00"), nullable=False
    )
    currency: Mapped[str] = mapped_column(String(8), default="CAD", nullable=False)
    compounding_frequency: Mapped[str] = mapped_column(
        String(24), default="monthly", nullable=False
    )


class InvestmentSnapshot(TimestampMixin, Base):
    """Historical valuation checkpoint for an investment holding."""

    __tablename__ = "investment_snapshots"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    holding_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("investment_holdings.id", ondelete="CASCADE"), index=True, nullable=False
    )
    recorded_at: Mapped[date] = mapped_column(Date, nullable=False)
    value: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    contribution_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), default=Decimal("0.00"), nullable=False
    )


class TriggerLog(TimestampMixin, Base):
    """Structured emotional and situational spending trigger record."""

    __tablename__ = "trigger_logs"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    urge_intensity: Mapped[int] = mapped_column(Integer, nullable=False)
    emotions: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    situation: Mapped[str] = mapped_column(Text, default="", nullable=False)
    spent_money: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    alternative_action: Mapped[str] = mapped_column(Text, default="", nullable=False)


class AbstinenceCheckin(TimestampMixin, Base):
    """Daily zero-debting commitment enforcing one record per user per calendar date."""

    __tablename__ = "abstinence_checkins"
    __table_args__ = (UniqueConstraint("user_id", "checkin_date", name="uq_abstinence_user_date"),)

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    checkin_date: Mapped[date] = mapped_column(Date, nullable=False)
    is_abstinent: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    reflection_note: Mapped[str] = mapped_column(Text, default="", nullable=False)


class UserNotepad(TimestampMixin, Base):
    """Persistent free-form personal notepad scoped one-to-one with a user account."""

    __tablename__ = "user_notepads"

    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        nullable=False,
    )
    content: Mapped[str] = mapped_column(Text, default="", nullable=False)


class CreditScoreEntry(TimestampMixin, Base):
    """Historical credit score reading scoped per user with bureau source and optional notes."""

    __tablename__ = "credit_score_entries"
    __table_args__ = (Index("ix_credit_scores_user_date", "user_id", "recorded_date"),)

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    recorded_date: Mapped[date] = mapped_column(Date, nullable=False)
    score: Mapped[int] = mapped_column(Integer, nullable=False)
    bureau: Mapped[str] = mapped_column(String(32), default="equifax", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class RecurringPayment(TimestampMixin, Base):
    """Recurring monthly bill or scheduled payment displayed on the user's payment calendar."""

    __tablename__ = "recurring_payments"
    __table_args__ = (Index("ix_recurring_payments_user_due", "user_id", "due_day"),)

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    due_day: Mapped[int] = mapped_column(Integer, nullable=False)
    category_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    payment_method: Mapped[str] = mapped_column(String(32), default="debit", nullable=False)
    payment_account_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("payment_accounts.id", ondelete="SET NULL"), nullable=True
    )
    autopay: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class UserAISettings(TimestampMixin, Base):
    """Per-user Receipt AI provider preferences with encrypted optional API key."""

    __tablename__ = "user_ai_settings"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    ai_receipt_provider: Mapped[str] = mapped_column(String(32), default="default", nullable=False)
    ai_base_url: Mapped[str] = mapped_column(String(512), default="", nullable=False)
    ai_vision_model: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    ai_api_key_encrypted: Mapped[str] = mapped_column(Text, default="", nullable=False)
    ai_api_key_hint: Mapped[str] = mapped_column(String(32), default="", nullable=False)
