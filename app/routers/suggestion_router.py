"""
Purpose: Expose thin HTTP endpoint for tenant-scoped AJAX autocomplete field suggestions.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_suggestion_router.py
Invariants: Requires authenticated bearer token; delegates all querying and ranking to SuggestionService.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.suggestion_repository import SuggestionRepository
from app.schemas.auth import AuthContext
from app.schemas.suggestion import (
    MerchantMergeRequest,
    MerchantMergeResult,
    MerchantSummaryItem,
    SuggestionField,
    SuggestionListResponse,
)
from app.services.auth_service import require_auth_context
from app.services.suggestion_service import SuggestionService

router = APIRouter(prefix="/api/suggestions", tags=["suggestions"])


def _suggestion_service(db: Session) -> SuggestionService:
    return SuggestionService(SuggestionRepository(db))


@router.get("", response_model=SuggestionListResponse)
def list_suggestions(
    field: Annotated[SuggestionField, Query(description="Form field to autocomplete")],
    auth: Annotated[AuthContext, Depends(require_auth_context)],
    db: Annotated[Session, Depends(get_db)],
    q: Annotated[str, Query(max_length=120, description="Search substring")] = "",
    limit: Annotated[int, Query(ge=1, le=25)] = 10,
) -> SuggestionListResponse:
    """Return ranked AJAX autocomplete suggestions for the authenticated user."""
    return _suggestion_service(db).get_suggestions(
        auth.actor_user_id,
        auth.actor_user_id,
        field=field,
        query=q,
        limit=limit,
    )


@router.get("/merchants", response_model=list[MerchantSummaryItem])
def list_merchants(
    auth: Annotated[AuthContext, Depends(require_auth_context)],
    db: Annotated[Session, Depends(get_db)],
) -> list[MerchantSummaryItem]:
    """List every distinct merchant/payee spelling across all months for the authenticated user."""
    return _suggestion_service(db).list_merchants(auth.actor_user_id, auth.actor_user_id)


@router.post("/merchants/merge", response_model=MerchantMergeResult)
def merge_merchants(
    payload: MerchantMergeRequest,
    auth: Annotated[AuthContext, Depends(require_auth_context)],
    db: Annotated[Session, Depends(get_db)],
) -> MerchantMergeResult:
    """Merge or rename selected merchant/payee spellings into one canonical target name."""
    return _suggestion_service(db).merge_merchants(
        auth.actor_user_id, auth.actor_user_id, payload
    )
