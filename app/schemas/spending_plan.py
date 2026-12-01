"""
Purpose: Define Pydantic v2 schemas for spending plans, customizable categories, transactions, and receipts.
Role: schema
Patterns: none
Tests: tests/test_spending_plan_service.py
Invariants: All amounts use Decimal; receipt extractions enforce a strict typed JSON contract.
"""

from __future__ import annotations

from datetime import date as dt_date
from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.account import PaymentMethod
from app.utils.date_validation import ValidatedDate

CategoryType = Literal["fixed_essential", "variable", "debt_payment", "savings"]
TransactionKind = Literal["expense", "debt_payment", "debt_interest"]


class SpendingPlanUpsert(BaseModel):
    """Payload to create or update a monthly spending plan."""

    month_year: str = Field(pattern=r"^\d{4}-\d{2}$")
    income_override_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    daily_limit: Decimal | None = Field(default=None, ge=Decimal("0"))
    weekly_limit: Decimal | None = Field(default=None, ge=Decimal("0"))
    seed_presets: bool = True


class BudgetCategoryCreate(BaseModel):
    """Payload to add a custom budget category to a spending plan."""

    plan_id: str
    parent_category_id: str | None = None
    name: str = Field(min_length=1, max_length=120)
    type: CategoryType
    planned_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    sort_order: int = 100


class BudgetCategoryUpdate(BaseModel):
    """Partial update payload to rename, retype, reallocate, reparent, reorder, or archive/restore a category."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    type: CategoryType | None = None
    parent_category_id: str | None = None
    planned_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    sort_order: int | None = None
    is_archived: bool | None = None


class BudgetCategoryRead(BaseModel):
    """Serialized budget category record."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    plan_id: str
    user_id: str
    parent_category_id: str | None
    name: str
    type: CategoryType
    planned_amount: Decimal
    sort_order: int
    is_system_template: bool
    is_archived: bool


class CategoryDeleteResult(BaseModel):
    """Outcome of deleting a category (hard-deleted if unused, soft-archived if transactions exist)."""

    category_id: str
    action: Literal["deleted", "archived"]


class SpendingPlanRead(BaseModel):
    """Monthly spending plan with baseline allocations, categories, and unallocated surplus."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    month_year: str
    computed_monthly_net_income: Decimal
    income_override_amount: Decimal | None
    effective_monthly_income: Decimal
    daily_limit: Decimal | None
    weekly_limit: Decimal | None
    fixed_essentials_total: Decimal
    variable_total: Decimal
    debt_payment_total: Decimal
    savings_total: Decimal
    total_planned_allocations: Decimal
    unallocated_surplus: Decimal
    categories: list[BudgetCategoryRead]
    archived_categories: list[BudgetCategoryRead] = Field(default_factory=list)


class TransactionCreate(BaseModel):
    """Payload to record a daily or monthly financial transaction."""

    category_id: str | None = None
    payment_account_id: str | None = None
    debt_id: str | None = None
    receipt_id: str | None = None
    date: ValidatedDate
    amount: Decimal = Field(gt=Decimal("0"))
    merchant: str = Field(default="", max_length=160)
    payment_method: PaymentMethod = "debit"
    is_unsecured_debt: bool | None = None
    notes: str = ""


class TransactionUpdate(BaseModel):
    """Partial update payload to edit an existing ledger transaction."""

    category_id: str | None = None
    payment_account_id: str | None = None
    date: ValidatedDate | None = None
    amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    merchant: str | None = Field(default=None, max_length=160)
    payment_method: PaymentMethod | None = None
    is_unsecured_debt: bool | None = None
    notes: str | None = None


class TransactionRead(BaseModel):
    """Serialized transaction ledger record."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    category_id: str | None
    category_name: str | None = None
    payment_account_id: str | None = None
    debt_id: str | None = None
    receipt_id: str | None
    date: dt_date
    amount: Decimal
    merchant: str
    payment_method: str = "debit"
    transaction_kind: TransactionKind = "expense"
    is_unsecured_debt: bool
    notes: str


class ReceiptLineItem(BaseModel):
    """Single extracted line item from a receipt."""

    description: str
    amount: Decimal = Field(ge=Decimal("0"))


class ReceiptExtraction(BaseModel):
    """Strict structured JSON schema returned by the Vision LLM receipt extraction adapter."""

    merchant: str
    date: dt_date
    total_amount: Decimal = Field(ge=Decimal("0"))
    currency: str = Field(default="CAD", min_length=3, max_length=8)
    line_items: list[ReceiptLineItem] = Field(default_factory=list)
    suggested_category: str
    confidence_score: Decimal = Field(ge=Decimal("0"), le=Decimal("1"))


class ReceiptUploadRequest(BaseModel):
    """Payload to ingest a receipt image/PDF (file name + content/hint) for AI extraction."""

    file_name: str = Field(min_length=1, max_length=255)
    content_base64: str = Field(default="")
    plan_id: str | None = None
    client_date: ValidatedDate | None = None


class ReceiptRead(BaseModel):
    """Persisted receipt record with extraction status and parsed payload."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    user_id: str
    file_path: str
    raw_ocr_json: dict[str, object]
    extraction_status: str
    confirmed_at: datetime | None


class ReceiptConfirmRequest(BaseModel):
    """User-confirmed receipt details to commit into the transaction ledger."""

    category_id: str | None = None
    payment_account_id: str | None = None
    date: ValidatedDate
    amount: Decimal = Field(gt=Decimal("0"))
    merchant: str = Field(min_length=1, max_length=160)
    payment_method: PaymentMethod = "debit"
    is_unsecured_debt: bool | None = None
    notes: str = ""
