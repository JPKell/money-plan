"""
Purpose: Orchestrate tenant-scoped AJAX autocomplete lookups across user financial history.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_suggestion_service.py
Invariants: Strict tenant isolation enforced before querying; limit clamped cleanly to 1..25.
"""

from __future__ import annotations

from app.repositories.suggestion_repository import SuggestionRepository
from app.schemas.suggestion import (
    MerchantMergeRequest,
    MerchantMergeResult,
    MerchantSummaryItem,
    SuggestionField,
    SuggestionItem,
    SuggestionListResponse,
)
from app.utils.errors import AuthorizationError, ValidationError


class SuggestionService:
    """Domain service for ranked per-user autocomplete suggestions."""

    def __init__(self, repo: SuggestionRepository) -> None:
        self._repo = repo

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's suggestions.")

    def get_suggestions(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        field: SuggestionField,
        query: str = "",
        limit: int = 10,
    ) -> SuggestionListResponse:
        """Return ranked autocomplete options for field matching query for target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        cleaned_query = query.strip()
        clamped_limit = min(25, max(1, limit))
        raw = self._repo.fetch_raw_candidates(target_user_id, field, cleaned_query)
        if field in {"merchant", "recurring_name"}:
            ranked = self._repo.rank_merchant_category_candidates(
                raw, cleaned_query, clamped_limit
            )
        else:
            ranked = self._repo.rank_candidates(raw, cleaned_query, clamped_limit)
        return SuggestionListResponse(
            field=field,
            query=cleaned_query,
            items=[
                SuggestionItem(value=val, count=cnt, hint=hint)
                for val, cnt, hint in ranked
            ],
        )

    def list_merchants(
        self, actor_user_id: str, target_user_id: str
    ) -> list[MerchantSummaryItem]:
        """Return every distinct merchant/payee spelling across all months for target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        rows = self._repo.list_distinct_merchants(target_user_id)
        return [
            MerchantSummaryItem(
                name=name,
                transaction_count=tx_cnt,
                recurring_count=rec_cnt,
                last_category=last_cat,
                categories=categories,
            )
            for name, tx_cnt, rec_cnt, last_cat, categories in rows
        ]

    def merge_merchants(
        self,
        actor_user_id: str,
        target_user_id: str,
        payload: MerchantMergeRequest,
    ) -> MerchantMergeResult:
        """Merge or rename selected merchant/payee spellings into payload.target_name."""
        self._enforce_tenant(actor_user_id, target_user_id)
        target = payload.target_name.strip()
        if not target:
            raise ValidationError("Target payee name cannot be blank.", code="INVALID_TARGET")

        seen: set[str] = set()
        sources: list[str] = []
        for raw in payload.source_names:
            cleaned = raw.strip()
            if not cleaned or cleaned == target or cleaned in seen:
                continue
            seen.add(cleaned)
            sources.append(cleaned)

        if not sources:
            raise ValidationError(
                "Select at least one payee name different from the target name.",
                code="NO_MERGE_SOURCES",
            )

        tx_updated, rec_updated = self._repo.merge_merchants(
            target_user_id,
            source_names=sources,
            target_name=target,
            include_recurring=payload.include_recurring,
        )
        return MerchantMergeResult(
            target_name=target,
            merged_sources=sources,
            transactions_updated=tx_updated,
            recurring_updated=rec_updated,
        )
