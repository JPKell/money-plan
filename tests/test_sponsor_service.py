from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.repositories.debt_repository import DebtRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.recovery_repository import RecoveryRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.repositories.sponsor_repository import SponsorRepository
from app.repositories.user_repository import UserRepository
from app.schemas.recovery import AbstinenceCheckinCreate, TriggerLogCreate
from app.schemas.spending_plan import SpendingPlanUpsert, TransactionCreate
from app.schemas.sponsor import (
    SponsorAcceptRequest,
    SponsorInviteCreate,
    SponsorPermissionsUpdate,
)
from app.services.debt_service import DebtService
from app.services.income_service import IncomeService
from app.services.recovery_service import RecoveryService
from app.services.spending_plan_service import SpendingPlanService
from app.services.sponsor_service import SponsorService
from app.utils.errors import AuthorizationError, ValidationError


def test_sponsor_state_machine_granular_permissions_redaction_and_revocation(
    db_session: Session,
) -> None:
    users = UserRepository(db_session)
    sponsee = users.create(
        email="sp_sponsee@example.com", display_name="Maya", password_hash="scrypt$a$b", role="sponsee"
    )
    sponsor = users.create(
        email="sp_sponsor@example.com", display_name="Sam", password_hash="scrypt$a$b", role="sponsor"
    )
    stranger = users.create(
        email="sp_stranger@example.com", display_name="Eve", password_hash="scrypt$a$b"
    )

    income_svc = IncomeService(IncomeRepository(db_session))
    plan_repo = SpendingPlanRepository(db_session)
    plan_svc = SpendingPlanService(plan_repo, income_svc)
    debt_svc = DebtService(DebtRepository(db_session), income_svc, plan_repo)
    recovery_svc = RecoveryService(RecoveryRepository(db_session), users)
    sponsor_svc = SponsorService(
        SponsorRepository(db_session), users, plan_svc, debt_svc, recovery_svc
    )

    # Seed sponsee private data (merchant name + private reflection note)
    plan_svc.upsert_plan(
        sponsee.id,
        sponsee.id,
        SpendingPlanUpsert(month_year="2026-11", income_override_amount=Decimal("3200.00")),
    )
    plan_svc.create_transaction(
        sponsee.id,
        sponsee.id,
        TransactionCreate(
            date=date(2026, 11, 10),
            amount=Decimal("55.00"),
            merchant="SECRET PRIVATE MERCHANT",
            notes="Confidential personal note",
        ),
    )
    recovery_svc.submit_checkin(
        sponsee.id,
        sponsee.id,
        AbstinenceCheckinCreate(
            checkin_date=date(2026, 11, 23), is_abstinent=True, reflection_note="PRIVATE JOURNAL"
        ),
    )
    recovery_svc.log_trigger(
        sponsee.id,
        sponsee.id,
        TriggerLogCreate(
            urge_intensity=7,
            emotions=["loneliness"],
            situation="PRIVATE SITUATION DETAILS",
            spent_money=False,
        ),
    )

    # Unlinked sponsor/stranger denied by default
    with pytest.raises(AuthorizationError):
        sponsor_svc.get_sponsee_summary(
            sponsor_id=sponsor.id, sponsee_id=sponsee.id, month_year="2026-11"
        )

    # Expired invite rejected
    now = datetime(2026, 11, 23, 10, 0, tzinfo=UTC)
    expired_inv = sponsor_svc.create_invite(
        sponsee.id, SponsorInviteCreate(expires_in_hours=1), now_utc=now
    )
    assert expired_inv.invite_token is not None
    with pytest.raises(ValidationError):
        sponsor_svc.accept_invite(
            sponsor.id,
            SponsorAcceptRequest(invite_token=expired_inv.invite_token),
            now_utc=now + timedelta(hours=2),
        )

    # Valid invite accepted; initially only share_abstinence=True
    inv = sponsor_svc.create_invite(
        sponsee.id,
        SponsorInviteCreate(share_abstinence=True, share_spending_summary=False),
        now_utc=now,
    )
    assert inv.invite_token is not None
    active = sponsor_svc.accept_invite(
        sponsor.id, SponsorAcceptRequest(invite_token=inv.invite_token), now_utc=now
    )
    assert active.status == "active"

    view1 = sponsor_svc.get_sponsee_summary(
        sponsor_id=sponsor.id, sponsee_id=sponsee.id, month_year="2026-11"
    )
    assert view1.abstinence is not None
    assert view1.spending_summary is None
    assert view1.trigger_patterns is None
    assert view1.prg_solvency is None

    # Sponsor cannot escalate their own permissions
    with pytest.raises(AuthorizationError):
        sponsor_svc.update_permissions(
            sponsor.id, active.id, SponsorPermissionsUpdate(share_spending_summary=True)
        )

    # Sponsee grants spending summary + triggers; private strings remain redacted
    sponsor_svc.update_permissions(
        sponsee.id,
        active.id,
        SponsorPermissionsUpdate(share_spending_summary=True, share_triggers=True, share_prg=True),
    )
    view2 = sponsor_svc.get_sponsee_summary(
        sponsor_id=sponsor.id, sponsee_id=sponsee.id, month_year="2026-11"
    )
    assert view2.spending_summary is not None
    assert view2.trigger_patterns is not None
    assert view2.prg_solvency is not None
    serialized = view2.model_dump_json()
    assert "SECRET PRIVATE MERCHANT" not in serialized
    assert "PRIVATE JOURNAL" not in serialized
    assert "PRIVATE SITUATION DETAILS" not in serialized

    # Stranger still denied
    with pytest.raises(AuthorizationError):
        sponsor_svc.get_sponsee_summary(
            sponsor_id=stranger.id, sponsee_id=sponsee.id, month_year="2026-11"
        )

    # Revoking immediately terminates sponsor read access
    sponsor_svc.revoke_link(sponsee.id, active.id)
    with pytest.raises(AuthorizationError):
        sponsor_svc.get_sponsee_summary(
            sponsor_id=sponsor.id, sponsee_id=sponsee.id, month_year="2026-11"
        )
