from datetime import UTC, date, datetime

from sqlalchemy.orm import Session

from app.repositories.recovery_repository import RecoveryRepository
from app.repositories.user_repository import UserRepository


def test_recovery_repository_tenant_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="rec1@example.com", display_name="R1", password_hash="scrypt$a$b")
    u2 = users.create(email="rec2@example.com", display_name="R2", password_hash="scrypt$a$b")
    repo = RecoveryRepository(db_session)

    repo.create_trigger(
        user_id=u1.id,
        occurred_at=datetime.now(UTC),
        urge_intensity=7,
        emotions=["stress", "fatigue"],
        situation="Late work night",
        spent_money=False,
        amount=None,
        alternative_action="Called sponsor",
    )
    repo.create_checkin(
        user_id=u1.id, checkin_date=date(2026, 11, 23), is_abstinent=True, reflection_note="Good day"
    )
    assert len(repo.list_triggers(u1.id)) == 1
    assert repo.list_triggers(u2.id) == []
    assert repo.get_checkin_by_date(u2.id, date(2026, 11, 23)) is None
