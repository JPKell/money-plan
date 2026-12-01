"""
Purpose: Define Pydantic v2 schemas for per-user credit score history entries.
Role: schema
Patterns: none
Tests: tests/test_credit_score_service.py
Invariants: Credit scores are bounded between 300 and 900; bureau is constrained to supported providers.
"""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.utils.date_validation import ValidatedDate

CreditBureau = Literal["equifax", "transunion", "experian", "other"]


class CreditScoreCreate(BaseModel):
    """Payload to record a credit score reading."""

    recorded_date: ValidatedDate
    score: int = Field(ge=300, le=900)
    bureau: CreditBureau = "equifax"
    notes: str = Field(default="", max_length=1000)


class CreditScoreUpdate(BaseModel):
    """Partial update payload for an existing credit score reading."""

    recorded_date: ValidatedDate | None = None
    score: int | None = Field(default=None, ge=300, le=900)
    bureau: CreditBureau | None = None
    notes: str | None = Field(default=None, max_length=1000)


class CreditScoreRead(BaseModel):
    """Serialized credit score history entry."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    recorded_date: date
    score: int
    bureau: CreditBureau
    notes: str
