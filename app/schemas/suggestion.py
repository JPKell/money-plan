"""
Purpose: Define Pydantic v2 DTOs for tenant-scoped AJAX autocomplete field suggestions.
Role: schema
Patterns: none
Tests: tests/test_suggestion_service.py
Invariants: Pure validation contracts; zero I/O; restricts field parameter to an explicit allowlist.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

SuggestionField = Literal[
    "merchant",
    "transaction_notes",
    "category_name",
    "recurring_name",
    "recurring_notes",
    "gig_label",
    "income_source_name",
    "institution",
    "creditor_name",
    "investment_account",
    "investment_ticker",
]


class SuggestionItem(BaseModel):
    """Single ranked autocomplete suggestion option."""

    value: str
    count: int = Field(default=1, ge=1)
    hint: str | None = None


class SuggestionListResponse(BaseModel):
    """Ranked list of autocomplete options for a field and search query."""

    field: SuggestionField
    query: str
    items: list[SuggestionItem]


class MerchantSummaryItem(BaseModel):
    """Exact distinct merchant/payee spelling with usage counts and all used categories."""

    name: str
    transaction_count: int = Field(default=0, ge=0)
    recurring_count: int = Field(default=0, ge=0)
    last_category: str | None = None
    categories: list[str] = Field(default_factory=list)


class MerchantMergeRequest(BaseModel):
    """Payload to merge/rename one or more merchant/payee spellings into target_name."""

    source_names: list[str] = Field(min_length=1, max_length=100)
    target_name: str = Field(min_length=1, max_length=160)
    include_recurring: bool = True


class MerchantMergeResult(BaseModel):
    """Summary of records updated by a merchant/payee merge operation."""

    target_name: str
    merged_sources: list[str]
    transactions_updated: int = Field(ge=0)
    recurring_updated: int = Field(ge=0)
