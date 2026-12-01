"""
Purpose: Define Pydantic v2 schemas for sponsor invites, granular sharing flags, and redacted views.
Role: schema
Patterns: none
Tests: tests/test_sponsor_service.py
Invariants: SponsorViewSummary exposes only aggregated read-only metrics permitted by sponsee flags.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.pressure_relief import SolvencySummary
from app.schemas.recovery import StreakSummary, TriggerPatternSummary

SponsorLinkStatus = Literal["pending", "active", "revoked"]


class SponsorInviteCreate(BaseModel):
    """Payload for a sponsee to create a time-limited sponsor invite with initial sharing flags."""

    expires_in_hours: int = Field(default=48, ge=1, le=168)
    share_abstinence: bool = True
    share_spending_summary: bool = False
    share_triggers: bool = False
    share_prg: bool = False


class SponsorAcceptRequest(BaseModel):
    """Payload for a sponsor to accept a sponsee's time-limited invite token."""

    invite_token: str = Field(min_length=8, max_length=128)


class SponsorPermissionsUpdate(BaseModel):
    """Sponsee-controlled granular boolean sharing flags."""

    share_abstinence: bool | None = None
    share_spending_summary: bool | None = None
    share_triggers: bool | None = None
    share_prg: bool | None = None


class SponsorLinkRead(BaseModel):
    """Serialized sponsor/sponsee link record."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    sponsor_id: str | None
    sponsee_id: str
    invite_token: str | None
    invite_expires_at: datetime | None
    status: SponsorLinkStatus
    share_abstinence: bool
    share_spending_summary: bool
    share_triggers: bool
    share_prg: bool
    created_at: datetime


class RedactedSpendingSummary(BaseModel):
    """Aggregated read-only spending summary omitting raw merchants, paychecks, and notes."""

    month_year: str
    effective_monthly_income: Decimal
    fixed_essentials_total: Decimal
    variable_total: Decimal
    debt_payment_total: Decimal
    savings_total: Decimal
    unallocated_surplus: Decimal


class SponsorViewSummary(BaseModel):
    """Granular, read-only sponsor oversight view gated strictly by sponsee boolean flags."""

    sponsee_id: str
    sponsee_display_name: str
    month_year: str
    abstinence: StreakSummary | None = None
    spending_summary: RedactedSpendingSummary | None = None
    trigger_patterns: TriggerPatternSummary | None = None
    prg_solvency: SolvencySummary | None = None
    prg_markdown: str | None = None
