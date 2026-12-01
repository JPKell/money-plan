from datetime import UTC, datetime

import pytest
from pydantic import ValidationError as PydanticValidationError

from app.schemas.auth import AuthContext, UserCreate, UserRead


def test_user_create_validates_password_and_role() -> None:
    valid = UserCreate(
        email="alice@example.com",
        display_name="Alice",
        password="StrongPassword123",
        role="sponsee",
        currency="CAD",
        timezone="America/Toronto",
    )
    assert valid.role == "sponsee"

    with pytest.raises(PydanticValidationError):
        UserCreate(email="alice@example.com", display_name="Alice", password="short")

    with pytest.raises(PydanticValidationError):
        UserCreate(
            email="alice@example.com",
            display_name="Alice",
            password="StrongPassword123",
            role="admin",  # type: ignore[arg-type]
        )


def test_user_read_never_exposes_password_hash() -> None:
    read = UserRead(
        id="u-1",
        email="alice@example.com",
        display_name="Alice",
        role="member",
        currency="USD",
        timezone="UTC",
        created_at=datetime.now(UTC),
    )
    dumped = read.model_dump()
    assert "password_hash" not in dumped
    ctx = AuthContext(
        actor_user_id="u-1", email="alice@example.com", role="member", currency="USD", timezone="UTC"
    )
    assert ctx.actor_user_id == "u-1"
