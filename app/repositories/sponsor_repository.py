"""
Purpose: SQLAlchemy repository managing sponsor_links invite tokens, state transitions, and permissions.
Role: repository
Patterns: repository-pattern
Tests: tests/test_sponsor_repository.py
Invariants: Enforces unique (sponsor_id, sponsee_id) pairing and parameterized queries only.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import SponsorLink


class SponsorRepository:
    """Repository owning persistence for the `sponsor_links` table."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def create_invite(
        self,
        *,
        sponsee_id: str,
        invite_token: str,
        invite_expires_at: datetime,
        share_abstinence: bool,
        share_spending_summary: bool,
        share_triggers: bool,
        share_prg: bool,
    ) -> SponsorLink:
        """Insert a pending sponsor invite link owned by sponsee_id."""
        link = SponsorLink(
            sponsor_id=None,
            sponsee_id=sponsee_id,
            invite_token=invite_token,
            invite_expires_at=invite_expires_at,
            status="pending",
            share_abstinence=share_abstinence,
            share_spending_summary=share_spending_summary,
            share_triggers=share_triggers,
            share_prg=share_prg,
        )
        self._db.add(link)
        self._db.commit()
        self._db.refresh(link)
        return link

    def get_by_id(self, link_id: str) -> SponsorLink | None:
        """Fetch a sponsor link by primary key."""
        stmt = select(SponsorLink).where(SponsorLink.id == link_id)
        return self._db.execute(stmt).scalar_one_or_none()

    def get_by_token(self, token: str) -> SponsorLink | None:
        """Fetch a sponsor link by invite token."""
        stmt = select(SponsorLink).where(SponsorLink.invite_token == token)
        return self._db.execute(stmt).scalar_one_or_none()

    def get_by_pair(self, sponsor_id: str, sponsee_id: str) -> SponsorLink | None:
        """Fetch an existing link between sponsor_id and sponsee_id."""
        stmt = select(SponsorLink).where(
            SponsorLink.sponsor_id == sponsor_id,
            SponsorLink.sponsee_id == sponsee_id,
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def list_for_user(self, user_id: str) -> list[SponsorLink]:
        """List all sponsor links where user_id is either sponsor or sponsee."""
        stmt = (
            select(SponsorLink)
            .where(or_(SponsorLink.sponsor_id == user_id, SponsorLink.sponsee_id == user_id))
            .order_by(SponsorLink.created_at.desc())
        )
        return list(self._db.execute(stmt).scalars().all())

    def save(self, link: SponsorLink) -> SponsorLink:
        """Commit state or permission updates to an existing SponsorLink."""
        self._db.commit()
        self._db.refresh(link)
        return link
