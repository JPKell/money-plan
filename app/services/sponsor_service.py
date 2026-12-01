"""
Purpose: Enforce sponsor/sponsee invite state machine, granular permission checks, and redacted views.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_sponsor_service.py
Invariants: Read-only sponsor access requires status=='active' and explicit sponsee boolean flags.
"""

from __future__ import annotations

import secrets
from datetime import UTC, datetime, timedelta

from app.models import SponsorLink
from app.repositories.sponsor_repository import SponsorRepository
from app.repositories.user_repository import UserRepository
from app.schemas.sponsor import (
    RedactedSpendingSummary,
    SponsorAcceptRequest,
    SponsorInviteCreate,
    SponsorLinkRead,
    SponsorPermissionsUpdate,
    SponsorViewSummary,
)
from app.services.debt_service import DebtService
from app.services.recovery_service import RecoveryService
from app.services.spending_plan_service import SpendingPlanService
from app.utils.errors import AuthorizationError, ConflictError, NotFoundError, ValidationError


def authorize_sponsor_read(
    repo: SponsorRepository,
    *,
    actor_user_id: str,
    target_user_id: str,
    permission_flag: str | None = None,
) -> SponsorLink:
    """Verify an active sponsor link exists and (optionally) that a specific sharing flag is True."""
    link = repo.get_by_pair(actor_user_id, target_user_id)
    if link is None or link.status != "active":
        raise AuthorizationError(
            "No active sponsor relationship exists for this sponsee.",
            code="SPONSOR_ACCESS_DENIED",
        )
    if permission_flag is not None and not bool(getattr(link, permission_flag, False)):
        raise AuthorizationError(
            f"Sponsee has not enabled '{permission_flag}' sharing.",
            code="SPONSOR_PERMISSION_DENIED",
        )
    return link


class SponsorService:
    """Service layer managing sponsor invites, revocations, permission flags, and redacted reads."""

    def __init__(
        self,
        repo: SponsorRepository,
        user_repo: UserRepository,
        plan_service: SpendingPlanService,
        debt_service: DebtService,
        recovery_service: RecoveryService,
    ) -> None:
        self._repo = repo
        self._users = user_repo
        self._plans = plan_service
        self._debts = debt_service
        self._recovery = recovery_service

    def create_invite(
        self, sponsee_id: str, payload: SponsorInviteCreate, *, now_utc: datetime | None = None
    ) -> SponsorLinkRead:
        """Generate a time-limited invite token that a sponsor can accept."""
        now = now_utc or datetime.now(UTC)
        token = secrets.token_urlsafe(24)
        expires = now + timedelta(hours=payload.expires_in_hours)
        link = self._repo.create_invite(
            sponsee_id=sponsee_id,
            invite_token=token,
            invite_expires_at=expires,
            share_abstinence=payload.share_abstinence,
            share_spending_summary=payload.share_spending_summary,
            share_triggers=payload.share_triggers,
            share_prg=payload.share_prg,
        )
        return SponsorLinkRead.model_validate(link)

    def accept_invite(
        self, sponsor_id: str, payload: SponsorAcceptRequest, *, now_utc: datetime | None = None
    ) -> SponsorLinkRead:
        """Accept a pending, non-expired invite token and transition link to active."""
        now = now_utc or datetime.now(UTC)
        link = self._repo.get_by_token(payload.invite_token)
        if link is None or link.status != "pending":
            raise NotFoundError("Invalid or unavailable sponsor invite token.", code="INVALID_INVITE")
        if link.sponsee_id == sponsor_id:
            raise ValidationError("A user cannot sponsor themselves.", code="SELF_SPONSOR_FORBIDDEN")
        if link.invite_expires_at is not None:
            exp = link.invite_expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=UTC)
            if now > exp:
                raise ValidationError("Sponsor invite token has expired.", code="INVITE_EXPIRED")

        existing_pair = self._repo.get_by_pair(sponsor_id, link.sponsee_id)
        if existing_pair is not None and existing_pair.id != link.id:
            raise ConflictError(
                "A sponsor link already exists between these two users.",
                code="SPONSOR_LINK_EXISTS",
            )

        link.sponsor_id = sponsor_id
        link.status = "active"
        link.invite_token = None
        saved = self._repo.save(link)
        return SponsorLinkRead.model_validate(saved)

    def update_permissions(
        self, actor_user_id: str, link_id: str, payload: SponsorPermissionsUpdate
    ) -> SponsorLinkRead:
        """Allow ONLY the sponsee to update granular sharing flags on a sponsor link."""
        link = self._repo.get_by_id(link_id)
        if link is None:
            raise NotFoundError("Sponsor link not found.", code="SPONSOR_LINK_NOT_FOUND")
        if link.sponsee_id != actor_user_id:
            raise AuthorizationError(
                "Only the sponsee can modify sponsor sharing permissions.",
                code="SPONSEE_ONLY_ACTION",
            )
        if payload.share_abstinence is not None:
            link.share_abstinence = payload.share_abstinence
        if payload.share_spending_summary is not None:
            link.share_spending_summary = payload.share_spending_summary
        if payload.share_triggers is not None:
            link.share_triggers = payload.share_triggers
        if payload.share_prg is not None:
            link.share_prg = payload.share_prg
        return SponsorLinkRead.model_validate(self._repo.save(link))

    def revoke_link(self, actor_user_id: str, link_id: str) -> SponsorLinkRead:
        """Revoke an existing sponsor link (permitted for either the sponsee or linked sponsor)."""
        link = self._repo.get_by_id(link_id)
        if link is None:
            raise NotFoundError("Sponsor link not found.", code="SPONSOR_LINK_NOT_FOUND")
        if actor_user_id not in {link.sponsee_id, link.sponsor_id}:
            raise AuthorizationError("Cannot revoke another user's sponsor link.")
        link.status = "revoked"
        link.invite_token = None
        return SponsorLinkRead.model_validate(self._repo.save(link))

    def list_links(self, actor_user_id: str) -> list[SponsorLinkRead]:
        """List all sponsor/sponsee links involving actor_user_id."""
        return [SponsorLinkRead.model_validate(x) for x in self._repo.list_for_user(actor_user_id)]

    def get_sponsee_summary(
        self,
        *,
        sponsor_id: str,
        sponsee_id: str,
        month_year: str,
    ) -> SponsorViewSummary:
        """Return an aggregated, read-only oversight summary strictly filtered by sponsee flags."""
        link = authorize_sponsor_read(
            self._repo, actor_user_id=sponsor_id, target_user_id=sponsee_id
        )
        sponsee = self._users.get_by_id(sponsee_id)
        if sponsee is None:
            raise NotFoundError("Sponsee not found.", code="USER_NOT_FOUND")

        abstinence = (
            self._recovery.get_streak_summary(
                sponsor_id, sponsee_id, month_year=month_year, allow_delegated_read=True
            )
            if link.share_abstinence
            else None
        )

        spending_summary: RedactedSpendingSummary | None = None
        if link.share_spending_summary:
            try:
                plan = self._plans.get_plan(
                    sponsor_id, sponsee_id, month_year, allow_delegated_read=True
                )
                spending_summary = RedactedSpendingSummary(
                    month_year=plan.month_year,
                    effective_monthly_income=plan.effective_monthly_income,
                    fixed_essentials_total=plan.fixed_essentials_total,
                    variable_total=plan.variable_total,
                    debt_payment_total=plan.debt_payment_total,
                    savings_total=plan.savings_total,
                    unallocated_surplus=plan.unallocated_surplus,
                )
            except NotFoundError:
                spending_summary = None

        trigger_patterns = (
            self._recovery.summarize_triggers(
                sponsor_id, sponsee_id, window_days=30, allow_delegated_read=True
            )
            if link.share_triggers
            else None
        )

        prg_solvency = None
        prg_markdown = None
        if link.share_prg:
            prg = self._debts.export_prg_summary(
                sponsor_id, sponsee_id, month_year, allow_delegated_read=True
            )
            prg_solvency = prg.solvency
            prg_markdown = prg.markdown

        return SponsorViewSummary(
            sponsee_id=sponsee.id,
            sponsee_display_name=sponsee.display_name,
            month_year=month_year,
            abstinence=abstinence,
            spending_summary=spending_summary,
            trigger_patterns=trigger_patterns,
            prg_solvency=prg_solvency,
            prg_markdown=prg_markdown,
        )
