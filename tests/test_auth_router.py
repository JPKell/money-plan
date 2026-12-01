import pytest
from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_auth_router_register_login_me_and_fail_closed(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers, user = register_and_get_headers(
        client, email="member1@example.com", display_name="Member One"
    )
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["id"] == user["id"]

    # Unauthenticated request rejected
    unauth = client.get("/api/auth/me")
    assert unauth.status_code == 401
    assert unauth.json()["code"] == "MISSING_TOKEN"

    # Login returns fresh bearer token with default theme/color_mode
    login = client.post(
        "/api/auth/login",
        json={"email": "member1@example.com", "password": "Recovery2026!"},
    )
    assert login.status_code == 200
    assert login.json()["token_type"] == "bearer"
    assert login.json()["user"]["theme"] == "slate"
    assert login.json()["user"]["color_mode"] == "light"

    # Persist theme and color_mode preferences onto the user account
    pref_res = client.patch(
        "/api/auth/preferences",
        headers=headers,
        json={"theme": "ocean", "color_mode": "dark"},
    )
    assert pref_res.status_code == 200
    assert pref_res.json()["theme"] == "ocean"
    assert pref_res.json()["color_mode"] == "dark"

    me_after = client.get("/api/auth/me", headers=headers)
    assert me_after.status_code == 200
    assert me_after.json()["theme"] == "ocean"
    assert me_after.json()["color_mode"] == "dark"

    # Invalid theme rejected
    bad_pref = client.patch(
        "/api/auth/preferences",
        headers=headers,
        json={"theme": "neon_invalid"},
    )
    assert bad_pref.status_code == 422

    # Unsetting AUTH_SECRET fails closed even with a previously issued token
    monkeypatch.delenv("AUTH_SECRET", raising=False)
    closed = client.get("/api/auth/me", headers=headers)
    assert closed.status_code == 401
    assert closed.json()["code"] == "AUTH_SECRET_MISSING"
