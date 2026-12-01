from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.repositories.sponsor_repository import SponsorRepository
from app.repositories.user_repository import UserRepository


def test_sponsor_repository_invite_and_pair_lookup(db_session: Session) -> None:
    users = UserRepository(db_session)
    sponsee = users.create(email="sponsee@example.com", display_name="Sponsee", password_hash="scrypt$a$b")
    sponsor = users.create(email="sponsor@example.com", display_name="Sponsor", password_hash="scrypt$a$b")

    repo = SponsorRepository(db_session)
    link = repo.create_invite(
        sponsee_id=sponsee.id,
        invite_token="tok-1234567890",
        invite_expires_at=datetime.now(UTC) + timedelta(hours=24),
        share_abstinence=True,
        share_spending_summary=False,
        share_triggers=False,
        share_prg=False,
    )
    assert repo.get_by_token("tok-1234567890") is not None
    link.sponsor_id = sponsor.id
    link.status = "active"
    repo.save(link)
    assert repo.get_by_pair(sponsor.id, sponsee.id) is not None
    assert len(repo.list_for_user(sponsor.id)) == 1
