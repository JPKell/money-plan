"""
Purpose: Verify HTTP endpoints, auth enforcement, persistence, and tenant isolation for /api/notepad.
Role: test
Patterns: none
Tests: tests/test_notepad_router.py
Invariants: Unauthenticated calls return 401; authenticated users can only access their own notes.
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_notepad_router_requires_auth_and_persists_per_account(client: TestClient) -> None:
    unauth = client.get("/api/notepad")
    assert unauth.status_code == 401

    headers_a, user_a = register_and_get_headers(client, email="notes_a@example.com")
    headers_b, user_b = register_and_get_headers(client, email="notes_b@example.com")

    # Initial GET returns empty persisted notepad
    res_a0 = client.get("/api/notepad", headers=headers_a)
    assert res_a0.status_code == 200
    assert res_a0.json()["user_id"] == user_a["id"]
    assert res_a0.json()["content"] == ""

    # PUT saves notes for user A
    put_a = client.put(
        "/api/notepad",
        headers=headers_a,
        json={"content": "Weekly action plan:\n1. Pack lunches\n2. Review spending plan"},
    )
    assert put_a.status_code == 200
    assert put_a.json()["content"] == "Weekly action plan:\n1. Pack lunches\n2. Review spending plan"

    # Subsequent GET reflects persisted notes
    res_a1 = client.get("/api/notepad", headers=headers_a)
    assert res_a1.status_code == 200
    assert res_a1.json()["content"] == "Weekly action plan:\n1. Pack lunches\n2. Review spending plan"

    # User B has an isolated empty notepad
    res_b0 = client.get("/api/notepad", headers=headers_b)
    assert res_b0.status_code == 200
    assert res_b0.json()["user_id"] == user_b["id"]
    assert res_b0.json()["content"] == ""

    # User B saving notes does not overwrite User A
    put_b = client.put("/api/notepad", headers=headers_b, json={"content": "User B private thoughts"})
    assert put_b.status_code == 200
    assert client.get("/api/notepad", headers=headers_a).json()["content"] == (
        "Weekly action plan:\n1. Pack lunches\n2. Review spending plan"
    )
