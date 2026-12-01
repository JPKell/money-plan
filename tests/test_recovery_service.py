from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.repositories.recovery_repository import RecoveryRepository
from app.repositories.user_repository import UserRepository
from app.schemas.recovery import AbstinenceCheckinCreate, TriggerLogCreate
from app.services.recovery_service import RecoveryService
from app.utils.errors import AuthorizationError, ConflictError


def test_recovery_service_unique_daily_checkin_streaks_triggers_and_isolation(
    db_session: Session,
) -> None:
    users = UserRepository(db_session)
    u1 = users.create(
        email="rs1@example.com",
        display_name="RS1",
        password_hash="scrypt$a$b",
        timezone="America/Los_Angeles",
    )
    u2 = users.create(email="rs2@example.com", display_name="RS2", password_hash="scrypt$a$b")

    svc = RecoveryService(RecoveryRepository(db_session), users)
    svc.log_trigger(
        u1.id,
        u1.id,
        TriggerLogCreate(urge_intensity=8, emotions=["anxiety", "boredom"], spent_money=True, amount=Decimal("45.00")),
    )
    svc.log_trigger(
        u1.id,
        u1.id,
        TriggerLogCreate(urge_intensity=4, emotions=["anxiety"], spent_money=False),
    )
    summary = svc.summarize_triggers(u1.id, u1.id, window_days=30)
    assert summary.total_triggers == 2
    assert summary.urge_to_spend_conversion_rate == Decimal("50.00")
    assert summary.top_emotions[0].emotion == "anxiety"

    now_utc = datetime(2026, 11, 23, 2, 0, tzinfo=UTC)  # Nov 22 local in LA
    c1 = svc.submit_checkin(u1.id, u1.id, AbstinenceCheckinCreate(is_abstinent=True), now_utc=now_utc)
    assert c1.checkin_date == date(2026, 11, 22)

    with pytest.raises(ConflictError):
        svc.submit_checkin(u1.id, u1.id, AbstinenceCheckinCreate(is_abstinent=True), now_utc=now_utc)

    streak = svc.get_streak_summary(u1.id, u1.id, now_utc=now_utc)
    assert streak.current_streak_days == 1
    assert streak.checked_in_today is True

    with pytest.raises(AuthorizationError):
        svc.get_streak_summary(u2.id, u1.id, now_utc=now_utc)
