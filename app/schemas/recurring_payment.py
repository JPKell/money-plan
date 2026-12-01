"""
Purpose: Define Pydantic v2 schemas for recurring monthly payments and log-paid ledger requests.
Role: schema
Patterns: none
Tests: tests/test_recurring_payment_service.py
Invariants: All amounts use Decimal; due_day is bounded 1-31; month_year follows YYYY-MM.
"""

from __future__ import annotations

from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.account import PaymentMethod
from app.utils.date_validation import ValidatedDate


class RecurringPaymentCreate(BaseModel):
    """Payload to create a recurring monthly payment on the calendar."""

    name: str = Field(min_length=1, max_length=120)
    amount: Decimal = Field(gt=Decimal("0"))
    due_day: int = Field(ge=1, le=31)
    category_name: str = Field(default="", max_length=120)
    payment_method: PaymentMethod = "debit"
    payment_account_id: str | None = None
    autopay: bool = False
    is_active: bool = True
    notes: str = Field(default="", max_length=1000)


class RecurringPaymentUpdate(BaseModel):
    """Partial update payload for an existing recurring monthly payment."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    due_day: int | None = Field(default=None, ge=1, le=31)
    category_name: str | None = Field(default=None, max_length=120)
    payment_method: PaymentMethod | None = None
    payment_account_id: str | None = None
    autopay: bool | None = None
    is_active: bool | None = None
    notes: str | None = Field(default=None, max_length=1000)


class RecurringPaymentRead(BaseModel):
    """Serialized recurring monthly payment record."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    name: str
    amount: Decimal
    due_day: int
    category_name: str
    payment_method: str
    payment_account_id: str | None
    autopay: bool
    is_active: bool
    notes: str


class RecurringPaymentLogRequest(BaseModel):
    """Payload to record a recurring payment as paid for a specific month."""

    month_year: str = Field(pattern=r"^\d{4}-\d{2}$")
    paid_date: ValidatedDate | None = None
    amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    notes: str | None = Field(default=None, max_length=1000)
