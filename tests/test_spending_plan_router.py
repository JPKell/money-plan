from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_spending_plan_router_and_receipt_workflow(client: TestClient) -> None:
    h_a, _ = register_and_get_headers(client, email="spr_a@example.com")
    h_b, _ = register_and_get_headers(client, email="spr_b@example.com")

    plan_resp = client.post(
        "/api/spending-plan/plans",
        headers=h_a,
        json={"month_year": "2026-11", "income_override_amount": "3800.00"},
    )
    assert plan_resp.status_code == 201
    plan = plan_resp.json()
    assert len(plan["categories"]) >= 20
    first_cat_id = plan["categories"][0]["id"]

    # User B cannot update User A's category
    cross = client.patch(
        f"/api/spending-plan/categories/{first_cat_id}",
        headers=h_b,
        json={"planned_amount": "999.00"},
    )
    assert cross.status_code == 404

    ext = client.post(
        "/api/spending-plan/receipts/extract",
        headers=h_a,
        json={"file_name": "groceries_receipt.jpg", "plan_id": plan["id"]},
    )
    assert ext.status_code == 201
    receipt_id = ext.json()["id"]
    assert ext.json()["extraction_status"] == "pending_confirmation"

    conf = client.post(
        f"/api/spending-plan/receipts/{receipt_id}/confirm",
        headers=h_a,
        json={
            "category_id": first_cat_id,
            "date": "2026-11-15",
            "amount": "64.25",
            "merchant": "Green Valley Market",
        },
    )
    assert conf.status_code == 201
    assert conf.json()["receipt_id"] == receipt_id


def test_cross_month_expense_entry_via_http(client: TestClient) -> None:
    headers, _ = register_and_get_headers(client, email="spr_cross@example.com")

    april_resp = client.post(
        "/api/spending-plan/plans",
        headers=headers,
        json={"month_year": "2026-04"},
    )
    assert april_resp.status_code == 201
    april_groceries = next(
        c for c in april_resp.json()["categories"] if c["name"] == "Groceries"
    )

    tx_resp = client.post(
        "/api/spending-plan/transactions",
        headers=headers,
        json={
            "category_id": april_groceries["id"],
            "date": "2026-05-08",
            "amount": "54.25",
            "merchant": "May Grocer",
        },
    )
    assert tx_resp.status_code == 201
    created_tx = tx_resp.json()
    assert created_tx["category_name"] == "Groceries"

    may_plan_resp = client.post(
        "/api/spending-plan/plans",
        headers=headers,
        json={"month_year": "2026-05"},
    )
    assert may_plan_resp.status_code == 201
    may_groceries = next(
        c for c in may_plan_resp.json()["categories"] if c["name"] == "Groceries"
    )

    may_txs_resp = client.get(
        "/api/spending-plan/transactions?start_date=2026-05-01&end_date=2026-05-31",
        headers=headers,
    )
    assert may_txs_resp.status_code == 200
    may_txs = may_txs_resp.json()
    assert len(may_txs) == 1
    assert may_txs[0]["category_id"] == may_groceries["id"]
    assert may_txs[0]["category_name"] == "Groceries"
