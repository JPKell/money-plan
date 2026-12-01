"""Shared pytest fixtures providing isolated per-test SQLite DB and FastAPI TestClient."""

from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db import configure_database, get_db, get_session_factory, init_db
from app.main import create_app


@pytest.fixture()
def auth_secret(monkeypatch: pytest.MonkeyPatch) -> str:
    """Configure a deterministic AUTH_SECRET confined to test fixtures."""
    secret = "test-suite-secret-key-32-bytes-long!"
    monkeypatch.setenv("AUTH_SECRET", secret)
    monkeypatch.setenv("AI_RECEIPT_PROVIDER", "mock")
    return secret


@pytest.fixture()
def db_session(tmp_path: Path) -> Generator[Session, None, None]:
    """Provide a clean, isolated database session backed by a temporary SQLite file."""
    db_file = tmp_path / "test_money_plan.db"
    engine = configure_database(f"sqlite+pysqlite:///{db_file}")
    init_db(engine)
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture()
def client(db_session: Session, auth_secret: str) -> Generator[TestClient, None, None]:
    """Provide a FastAPI TestClient wired to the isolated test database session."""
    _ = auth_secret
    app = create_app()

    def _override_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = _override_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def register_and_get_headers(
    client: TestClient,
    *,
    email: str,
    display_name: str = "Member",
    password: str = "Recovery2026!",
    role: str = "member",
    timezone: str = "UTC",
    currency: str = "USD",
) -> tuple[dict[str, str], dict[str, object]]:
    """Helper to register a user via the HTTP API and return (auth_headers, user_dict)."""
    resp = client.post(
        "/api/auth/register",
        json={
            "email": email,
            "display_name": display_name,
            "password": password,
            "role": role,
            "timezone": timezone,
            "currency": currency,
        },
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, body["user"]
