from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_debt_router_endpoints_and_prg_export(client: TestClient) -> None:
    headers, _ = register_and_get_headers(client, email="debt_api@example.com")
    resp = client.post(
        "/api/pressure-relief/debts",
        headers=headers,
        json={
            "creditor_name": "Bank Card",
            "debt_type": "credit_card",
            "balance": "2400.00",
            "apr": "18.00",
            "min_payment": "70.00",
            "planned_payment": "200.00",
        },
    )
    assert resp.status_code == 201
    debt_id = resp.json()["id"]

    # Planned below minimum is allowed (user-requested flexibility)
    low_resp = client.post(
        "/api/pressure-relief/debts",
        headers=headers,
        json={
            "creditor_name": "Medical Plan",
            "debt_type": "medical",
            "balance": "500.00",
            "apr": "0.00",
            "min_payment": "50.00",
            "planned_payment": "25.00",
        },
    )
    assert low_resp.status_code == 201
    low_id = low_resp.json()["id"]

    # Update debt values
    upd = client.patch(
        f"/api/pressure-relief/debts/{debt_id}",
        headers=headers,
        json={"planned_payment": "250.00", "apr": "17.50"},
    )
    assert upd.status_code == 200
    assert upd.json()["planned_payment"] == "250.00"

    # Add auto-calculated monthly interest (17.5% APR on $2400 = $35.00)
    auto_int = client.post(
        f"/api/pressure-relief/debts/{debt_id}/interest",
        headers=headers,
        json={"charge_date": "2026-11-24"},
    )
    assert auto_int.status_code == 201
    assert auto_int.json()["interest_added"] == "35.00"
    assert auto_int.json()["new_balance"] == "2435.00"

    # Add explicit custom interest amount
    custom_int = client.post(
        f"/api/pressure-relief/debts/{debt_id}/interest",
        headers=headers,
        json={"amount": "15.00", "charge_date": "2026-11-25", "notes": "Statement adjustment"},
    )
    assert custom_int.status_code == 201
    assert custom_int.json()["new_balance"] == "2450.00"

    # Record payment reducing balance & logging transaction
    pay = client.post(
        f"/api/pressure-relief/debts/{low_id}/payments",
        headers=headers,
        json={"amount": "500.00", "payment_date": "2026-11-24", "notes": "Paid in full"},
    )
    assert pay.status_code == 201
    assert pay.json()["new_balance"] == "0.00"
    assert pay.json()["debt"]["status"] == "paid_off"

    amort = client.get("/api/pressure-relief/amortization?strategy=avalanche", headers=headers)
    assert amort.status_code == 200
    assert amort.json()["months_to_payoff"] > 0

    prg = client.get("/api/pressure-relief/prg-export?month_year=2026-11", headers=headers)
    assert prg.status_code == 200
    assert "Bank Card" in prg.json()["markdown"]

    # Delete debt works
    del_resp = client.delete(f"/api/pressure-relief/debts/{low_id}", headers=headers)
    assert del_resp.status_code == 204
