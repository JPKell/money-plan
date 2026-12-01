"""
Purpose: Define Pydantic v2 schemas for user payment accounts, cards, wallets, and payment methods.
Role: schema
Patterns: none
Tests: tests/test_account_service.py
Invariants: All monetary balances and credit limits use Decimal; last_four is sanitized to up to 4 chars.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

AccountType = Literal[
    "checking",
    "savings",
    "debit_card",
    "credit_card",
    "line_of_credit",
    "prepaid_credit_card",
    "cash",
    "e_transfer",
    "prepaid",
    "other",
]

PaymentMethod = Literal[
    "debit",
    "cash",
    "credit_card",
    "prepaid_credit_card",
    "e_transfer",
    "bank_transfer",
    "cheque",
    "prepaid",
    "other",
]


class PaymentAccountCreate(BaseModel):
    """Payload to register a bank account, card, or cash wallet."""

    name: str = Field(min_length=1, max_length=120)
    account_type: AccountType = "checking"
    institution: str = Field(default="", max_length=120)
    last_four: str = Field(default="", max_length=4)
    current_balance: Decimal = Field(default=Decimal("0.00"))
    credit_limit: Decimal | None = Field(default=None, ge=Decimal("0"))
    currency: str = Field(default="CAD", min_length=3, max_length=8)
    notes: str = Field(default="", max_length=500)


class PaymentAccountUpdate(BaseModel):
    """Partial update payload to edit an account's name, balance, limit, or active status."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    account_type: AccountType | None = None
    institution: str | None = Field(default=None, max_length=120)
    last_four: str | None = Field(default=None, max_length=4)
    current_balance: Decimal | None = None
    credit_limit: Decimal | None = Field(default=None, ge=Decimal("0"))
    currency: str | None = Field(default=None, min_length=3, max_length=8)
    is_active: bool | None = None
    notes: str | None = Field(default=None, max_length=500)


class PaymentAccountRead(BaseModel):
    """Serialized payment account / card record."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    name: str
    account_type: AccountType
    institution: str
    last_four: str
    current_balance: Decimal
    credit_limit: Decimal | None
    currency: str
    is_active: bool
    notes: str
    linked_debt_id: str | None = None
    created_at: datetime
