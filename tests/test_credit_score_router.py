"""
Purpose: Verify HTTP endpoints and tenant isolation for credit score tracking.
Role: test
Patterns: contract-first-test
Tests: tests/test_credit_score_router.py
Invariants: Authenticated users can create, list, edit, and delete only their own credit score entries.
"""

from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_credit_score_router_crud_and_isolation(client: TestClient) -> None:
    h_a, _ = register_and_get_headers(client, email="csr_a@example.com")
    h_b, _ = register_and_get_headers(client, email="csr_b@example.com")

    created = client.post(
        "/api/credit-scores",
        headers=h_a,
        json={
            "recorded_date": "2026-05-01",
            "score": 682,
            "bureau": "equifax",
            "notes": "After April debt payment",
        },
    )
    assert created.status_code == 201
    entry_id = created.json()["id"]
    assert created.json()["score"] == 682

    # User B cannot see or mutate User A's entry
    assert client.get("/api/credit-scores", headers=h_b).json() == []
    assert (
        client.patch(
            f"/api/credit-scores/{entry_id}",
            headers=h_b,
            json={"score": 710},
        ).status_code
        == 404
    )

    patched = client.patch(
        f"/api/credit-scores/{entry_id}",
        headers=h_a,
        json={"score": 695, "notes": "Corrected reading"},
    )
    assert patched.status_code == 200
    assert patched.json()["score"] == 695

    deleted = client.delete(f"/api/credit-scores/{entry_id}", headers=h_a)
    assert deleted.status_code == 204
    assert client.get("/api/credit-scores", headers=h_a).json() == []
