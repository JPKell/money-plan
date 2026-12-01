from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_account_router_and_transaction_payment_method_integration(client: TestClient) -> None:
    headers, _ = register_and_get_headers(client, email="accounts_api@example.com")

    # Create checking account
    acc_resp = client.post(
        "/api/accounts",
        headers=headers,
        json={
            "name": "TD Chequing",
            "account_type": "checking",
            "institution": "TD Canada Trust",
            "last_four": "4102",
            "current_balance": "1500.00",
        },
    )
    assert acc_resp.status_code == 201
    acc_id = acc_resp.json()["id"]

    # Record transaction with payment_method & linked account -> deducts from checking balance!
    tx_resp = client.post(
        "/api/spending-plan/transactions",
        headers=headers,
        json={
            "date": "2026-11-24",
            "amount": "85.25",
            "merchant": "No Frills",
            "payment_method": "debit",
            "payment_account_id": acc_id,
            "is_unsecured_debt": False,
        },
    )
    assert tx_resp.status_code == 201
    assert tx_resp.json()["payment_method"] == "debit"
    assert tx_resp.json()["payment_account_id"] == acc_id

    listed = client.get("/api/accounts", headers=headers)
    assert listed.status_code == 200
    assert listed.json()[0]["current_balance"] == "1414.75"

    # Update & delete
    upd = client.patch(
        f"/api/accounts/{acc_id}",
        headers=headers,
        json={"name": "TD Primary Chequing", "current_balance": "1600.00"},
    )
    assert upd.status_code == 200
    assert upd.json()["name"] == "TD Primary Chequing"

    dl = client.delete(f"/api/accounts/{acc_id}", headers=headers)
    assert dl.status_code == 204
