import pytest
from sqlalchemy.orm import Session

from app.repositories.user_repository import UserRepository
from app.schemas.auth import LoginRequest, UserCreate
from app.services.auth_service import AuthService, hash_password, verify_password
from app.utils.errors import AuthError, ConflictError


def test_password_hashing_and_verification() -> None:
    hashed = hash_password("SecretRecovery99!")
    assert hashed.startswith("scrypt$")
    assert verify_password("SecretRecovery99!", hashed) is True
    assert verify_password("WrongPassword", hashed) is False
    assert verify_password("SecretRecovery99!", "invalid-format") is False


def test_auth_service_register_login_and_fail_closed_secret(
    db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    service = AuthService(UserRepository(db_session))

    # Fail-closed when AUTH_SECRET is unset
    monkeypatch.delenv("AUTH_SECRET", raising=False)
    with pytest.raises(AuthError) as exc_info:
        service.register(
            UserCreate(email="bob@example.com", display_name="Bob", password="StrongPassword123")
        )
    assert exc_info.value.code == "AUTH_SECRET_MISSING"

    monkeypatch.setenv("AUTH_SECRET", "unit-test-secret-key-at-least-32-chars!")
    reg = service.register(
        UserCreate(email="bob@example.com", display_name="Bob", password="StrongPassword123")
    )
    assert reg.user.email == "bob@example.com"

    with pytest.raises(ConflictError):
        service.register(
            UserCreate(email="bob@example.com", display_name="Bob2", password="StrongPassword123")
        )

    logged = service.login(LoginRequest(email="bob@example.com", password="StrongPassword123"))
    ctx = service.verify_token(logged.access_token)
    assert ctx.actor_user_id == reg.user.id

    with pytest.raises(AuthError):
        service.login(LoginRequest(email="bob@example.com", password="WrongPassword"))

    with pytest.raises(AuthError):
        service.verify_token("not.a.valid.jwt")
