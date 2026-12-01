"""
Purpose: Define Pydantic v2 schemas for spending trigger logs, pattern aggregations, and abstinence streaks.
Role: schema
Patterns: none
Tests: tests/test_recovery_service.py
Invariants: Urge intensity is bounded 1-10; daily check-ins bind to a single calendar date per user.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from app.utils.date_validation import ValidatedDate, ValidatedDateTime


class TriggerLogCreate(BaseModel):
    """Payload to record an emotional or situational spending trigger."""

    occurred_at: ValidatedDateTime | None = None
    urge_intensity: int = Field(ge=1, le=10)
    emotions: list[str] = Field(min_length=1)
    situation: str = Field(default="", max_length=1000)
    spent_money: bool = False
    amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    alternative_action: str = Field(default="", max_length=1000)


class TriggerLogUpdate(BaseModel):
    """Partial update payload for an existing spending trigger log."""

    urge_intensity: int | None = Field(default=None, ge=1, le=10)
    emotions: list[str] | None = Field(default=None, min_length=1)
    situation: str | None = Field(default=None, max_length=1000)
    spent_money: bool | None = None
    amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    alternative_action: str | None = Field(default=None, max_length=1000)


class TriggerLogRead(BaseModel):
    """Serialized spending trigger event."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    occurred_at: datetime
    urge_intensity: int
    emotions: list[str]
    situation: str
    spent_money: bool
    amount: Decimal | None
    alternative_action: str


class EmotionCount(BaseModel):
    """Frequency count for a single emotion tag."""

    emotion: str
    count: int


class TriggerPatternSummary(BaseModel):
    """Time-windowed behavioral trigger aggregation (safe for aggregated sponsor sharing)."""

    window_days: int
    total_triggers: int
    spent_count: int
    urge_to_spend_conversion_rate: Decimal
    average_urge_intensity: Decimal
    top_emotions: list[EmotionCount]


class AbstinenceCheckinCreate(BaseModel):
    """Payload to submit a daily zero-debting check-in (defaults to today in user's timezone)."""

    checkin_date: ValidatedDate | None = None
    is_abstinent: bool = True
    reflection_note: str = Field(default="", max_length=2000)


class AbstinenceCheckinRead(BaseModel):
    """Serialized daily abstinence commitment record."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    checkin_date: date
    is_abstinent: bool
    reflection_note: str


class CalendarMonthSummary(BaseModel):
    """Calendar-month breakdown of abstinence check-ins."""

    month_year: str
    abstinent_days: int
    lapse_days: int
    checked_in_days: int
    days_in_month: int


class StreakSummary(BaseModel):
    """Current and longest zero-debting streak metrics computed in the user's configured timezone."""

    timezone: str
    today_local: date
    current_streak_days: int
    longest_streak_days: int
    checked_in_today: bool
    month_summary: CalendarMonthSummary
