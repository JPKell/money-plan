"""
Purpose: Verify HTTP endpoints for recurring monthly payments and log-paid ledger recording.
Role: test
Patterns: contract-first-test
Tests: tests/test_recurring_payment_router.py
Invariants: All endpoints enforce AuthContext and strict tenant isolation.
"""

from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_recurring_payment_router_crud_and_log_paid(client: TestClient) -> None:
    h_a, _ = register_and_get_headers(client, email="rpr_a@example.com")
    h_b, _ = register_and_get_headers(client, email="rpr_b@example.com")

    created = client.post(
        "/api/recurring-payments",
        headers=h_a,
        json={
            "name": "Rogers Internet",
            "amount": "95.00",
            "due_day": 15,
            "category_name": "Internet & Phone",
            "payment_method": "debit",
            "autopay": True,
        },
    )
    assert created.status_code == 201
    pid = created.json()["id"]

    # User B cannot access or mutate User A's recurring payment
    assert client.get("/api/recurring-payments", headers=h_b).json() == []
    assert (
        client.patch(
            f"/api/recurring-payments/{pid}",
            headers=h_b,
            json={"amount": "10.00"},
        ).status_code
        == 404
    )

    patched = client.patch(
        f"/api/recurring-payments/{pid}",
        headers=h_a,
        json={"amount": "105.00", "due_day": 18},
    )
    assert patched.status_code == 200
    assert patched.json()["due_day"] == 18

    logged = client.post(
        f"/api/recurring-payments/{pid}/log-paid",
        headers=h_a,
        json={"month_year": "2026-05"},
    )
    assert logged.status_code == 201
    assert logged.json()["date"] == "2026-05-18"
    assert logged.json()["category_name"] == "Internet & Phone"

    deleted = client.delete(f"/api/recurring-payments/{pid}", headers=h_a)
    assert deleted.status_code == 204
    assert client.get("/api/recurring-payments", headers=h_a).json() == []
