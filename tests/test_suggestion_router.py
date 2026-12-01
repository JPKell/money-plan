"""
Purpose: Verify HTTP authentication, query filtering, and tenant scoping for GET /api/suggestions.
Role: test
Patterns: contract-first-test
Tests: tests/test_suggestion_router.py
Invariants: Unauthenticated callers receive 401; authenticated users only see their own historical field suggestions.
"""

from fastapi.testclient import TestClient


def _auth_headers(client: TestClient, email: str, name: str) -> dict[str, str]:
    reg = client.post(
        "/api/auth/register",
        json={"email": email, "display_name": name, "password": "password123"},
    )
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_suggestions_router_returns_filtered_tenant_scoped_options(client: TestClient) -> None:
    assert client.get("/api/suggestions?field=merchant").status_code == 401

    h1 = _auth_headers(client, "ajax1@example.com", "Ajax One")
    h2 = _auth_headers(client, "ajax2@example.com", "Ajax Two")

    # Seed spending plan & transaction for user 1
    plan_res = client.post("/api/spending-plan/plans", json={"month_year": "2026-11"}, headers=h1)
    assert plan_res.status_code == 201
    cat_id = plan_res.json()["categories"][0]["id"]

    tx_res = client.post(
        "/api/spending-plan/transactions",
        json={
            "category_id": cat_id,
            "date": "2026-11-05",
            "amount": "42.50",
            "merchant": "Costco Wholesale",
            "notes": "Bulk groceries",
        },
        headers=h1,
    )
    assert tx_res.status_code == 201

    # User 1 searches "cost"
    res1 = client.get("/api/suggestions?field=merchant&q=cost", headers=h1)
    assert res1.status_code == 200
    body = res1.json()
    assert body["field"] == "merchant"
    assert body["query"] == "cost"
    assert [item["value"] for item in body["items"]] == ["Costco Wholesale"]

    # User 2 sees zero results for "cost"
    res2 = client.get("/api/suggestions?field=merchant&q=cost", headers=h2)
    assert res2.status_code == 200
    assert res2.json()["items"] == []
