"""
Purpose: Expose thin HTTP endpoints for sponsor invites, permission flags, revocation, and read-only views.
Role: router
Patterns: thin-router, structured-errors
Tests: tests/test_sponsor_router.py
Invariants: Enforces authenticated AuthContext and delegates all RBAC checks to SponsorService.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.repositories.debt_repository import DebtRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.recovery_repository import RecoveryRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.repositories.sponsor_repository import SponsorRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auth import AuthContext
from app.schemas.sponsor import (
    SponsorAcceptRequest,
    SponsorInviteCreate,
    SponsorLinkRead,
    SponsorPermissionsUpdate,
    SponsorViewSummary,
)
from app.services.auth_service import require_auth_context
from app.services.debt_service import DebtService
from app.services.income_service import IncomeService
from app.services.recovery_service import RecoveryService
from app.services.spending_plan_service import SpendingPlanService
from app.services.sponsor_service import SponsorService

router = APIRouter(prefix="/api/sponsor", tags=["sponsor"])
DbSession = Annotated[Session, Depends(get_db)]
CurrentAuth = Annotated[AuthContext, Depends(require_auth_context)]


def _build_service(db: Session) -> SponsorService:
    income_svc = IncomeService(IncomeRepository(db))
    plan_repo = SpendingPlanRepository(db)
    plan_svc = SpendingPlanService(plan_repo, income_svc)
    debt_svc = DebtService(DebtRepository(db), income_svc, plan_repo)
    user_repo = UserRepository(db)
    recovery_svc = RecoveryService(RecoveryRepository(db), user_repo)
    return SponsorService(SponsorRepository(db), user_repo, plan_svc, debt_svc, recovery_svc)


@router.post("/invites", response_model=SponsorLinkRead, status_code=status.HTTP_201_CREATED)
def create_sponsor_invite(
    payload: SponsorInviteCreate, auth: CurrentAuth, db: DbSession
) -> SponsorLinkRead:
    """Create a time-limited sponsor invite token as a sponsee."""
    return _build_service(db).create_invite(auth.actor_user_id, payload)


@router.post("/invites/accept", response_model=SponsorLinkRead)
def accept_sponsor_invite(
    payload: SponsorAcceptRequest, auth: CurrentAuth, db: DbSession
) -> SponsorLinkRead:
    """Accept a pending sponsor invite token."""
    return _build_service(db).accept_invite(auth.actor_user_id, payload)


@router.get("/links", response_model=list[SponsorLinkRead])
def list_sponsor_links(auth: CurrentAuth, db: DbSession) -> list[SponsorLinkRead]:
    """List sponsor/sponsee links involving the authenticated user."""
    return _build_service(db).list_links(auth.actor_user_id)


@router.patch("/links/{link_id}/permissions", response_model=SponsorLinkRead)
def update_sponsor_permissions(
    link_id: str, payload: SponsorPermissionsUpdate, auth: CurrentAuth, db: DbSession
) -> SponsorLinkRead:
    """Update granular read-only sharing flags (sponsee only)."""
    return _build_service(db).update_permissions(auth.actor_user_id, link_id, payload)


@router.post("/links/{link_id}/revoke", response_model=SponsorLinkRead)
def revoke_sponsor_link(link_id: str, auth: CurrentAuth, db: DbSession) -> SponsorLinkRead:
    """Revoke an active or pending sponsor link."""
    return _build_service(db).revoke_link(auth.actor_user_id, link_id)


@router.get("/sponsees/{sponsee_id}/summary", response_model=SponsorViewSummary)
def get_sponsee_summary(
    sponsee_id: str,
    auth: CurrentAuth,
    db: DbSession,
    month_year: Annotated[str | None, Query(pattern=r"^\d{4}-\d{2}$")] = None,
) -> SponsorViewSummary:
    """Fetch a read-only, permission-gated summary for a linked sponsee."""
    resolved = month_year or date.today().strftime("%Y-%m")
    return _build_service(db).get_sponsee_summary(
        sponsor_id=auth.actor_user_id, sponsee_id=sponsee_id, month_year=resolved
    )
