from sqlalchemy.orm import Session

from app.repositories.user_repository import UserRepository


def test_user_repository_normalizes_email_and_fetches(db_session: Session) -> None:
    repo = UserRepository(db_session)
    created = repo.create(
        email="  Alice@Example.COM ",
        display_name="Alice",
        password_hash="scrypt$salt$hash",
        role="sponsee",
        currency="cad",
        timezone="America/Toronto",
    )
    assert created.email == "alice@example.com"
    assert created.currency == "CAD"

    by_id = repo.get_by_id(created.id)
    assert by_id is not None and by_id.id == created.id

    by_email = repo.get_by_email("ALICE@example.com")
    assert by_email is not None and by_email.id == created.id
    assert repo.get_by_email("missing@example.com") is None
