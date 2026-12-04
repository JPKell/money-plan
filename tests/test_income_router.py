from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_income_router_flow_and_cross_tenant_isolation(client: TestClient) -> None:
    h_a, _ = register_and_get_headers(client, email="inc_a@example.com", display_name="User A")
    h_b, _ = register_and_get_headers(client, email="inc_b@example.com", display_name="User B")

    src_resp = client.post(
        "/api/income/sources",
        headers=h_a,
        json={
            "name": "Biweekly Retail",
            "pay_structure": "biweekly_variable",
            "lookback_days": 90,
            "projection_mode": "rolling_average",
        },
    )
    assert src_resp.status_code == 201
    source_id = src_resp.json()["id"]

    # User B cannot record a paycheck against User A's income source
    cross = client.post(
        "/api/income/paychecks",
        headers=h_b,
        json={
            "income_source_id": source_id,
            "pay_date": "2026-11-10",
            "net_amount": "1200.00",
            "hours_worked": "40",
        },
    )
    assert cross.status_code == 404

    ok = client.post(
        "/api/income/paychecks",
        headers=h_a,
        json={
            "income_source_id": source_id,
            "pay_date": "2026-11-10",
            "net_amount": "1200.00",
            "hours_worked": "40",
        },
    )
    assert ok.status_code == 201

    cf = client.get("/api/income/cash-flow?month_year=2026-11", headers=h_a)
    assert cf.status_code == 200
    assert cf.json()["normalized_monthly_net_income"] == "2600.00"


def test_income_router_target_account_deposits_and_cross_tenant_rejection(
    client: TestClient,
) -> None:
    h_a, _ = register_and_get_headers(client, email="inc_acc_a@example.com", display_name="User A")
    h_b, _ = register_and_get_headers(client, email="inc_acc_b@example.com", display_name="User B")

    acc_a_resp = client.post(
        "/api/accounts",
        headers=h_a,
        json={"name": "TD Chequing", "account_type": "checking", "current_balance": "100.00"},
    )
    assert acc_a_resp.status_code == 201
    acc_a_id = acc_a_resp.json()["id"]

    acc_b_resp = client.post(
        "/api/accounts",
        headers=h_b,
        json={"name": "Bob Chequing", "account_type": "checking", "current_balance": "50.00"},
    )
    assert acc_b_resp.status_code == 201
    acc_b_id = acc_b_resp.json()["id"]

    # User A cannot set User B's account as default target account
    bad_src = client.post(
        "/api/income/sources",
        headers=h_a,
        json={
            "name": "Bad Stream",
            "pay_structure": "biweekly_variable",
            "payment_account_id": acc_b_id,
        },
    )
    assert bad_src.status_code == 404

    # Create source with default target account
    src_resp = client.post(
        "/api/income/sources",
        headers=h_a,
        json={
            "name": "Day Job",
            "pay_structure": "biweekly_variable",
            "payment_account_id": acc_a_id,
        },
    )
    assert src_resp.status_code == 201
    assert src_resp.json()["payment_account_id"] == acc_a_id
    src_id = src_resp.json()["id"]

    # Log paycheck inheriting source default account -> balance increases 100 -> 1350
    pc_resp = client.post(
        "/api/income/paychecks",
        headers=h_a,
        json={
            "income_source_id": src_id,
            "pay_date": "2026-11-15",
            "net_amount": "1250.00",
        },
    )
    assert pc_resp.status_code == 201
    assert pc_resp.json()["payment_account_id"] == acc_a_id
    pc_id = pc_resp.json()["id"]

    accounts = client.get("/api/accounts", headers=h_a).json()
    assert accounts[0]["current_balance"] == "1350.00"

    # Edit paycheck amount -> balance updates to 1450
    upd_resp = client.patch(
        f"/api/income/paychecks/{pc_id}",
        headers=h_a,
        json={"net_amount": "1350.00"},
    )
    assert upd_resp.status_code == 200
    assert client.get("/api/accounts", headers=h_a).json()[0]["current_balance"] == "1450.00"

    # Log gig job with explicit target account -> balance increases 1450 -> 1650
    gig_resp = client.post(
        "/api/income/gig-jobs",
        headers=h_a,
        json={
            "job_date": "2026-11-16",
            "label": "Delivery",
            "net_amount": "200.00",
            "payment_account_id": acc_a_id,
        },
    )
    assert gig_resp.status_code == 201
    assert gig_resp.json()["payment_account_id"] == acc_a_id
    gig_id = gig_resp.json()["id"]
    assert client.get("/api/accounts", headers=h_a).json()[0]["current_balance"] == "1650.00"

    # Delete both -> balance returns to 100.00
    assert client.delete(f"/api/income/paychecks/{pc_id}", headers=h_a).status_code == 204
    assert client.delete(f"/api/income/gig-jobs/{gig_id}", headers=h_a).status_code == 204
    assert client.get("/api/accounts", headers=h_a).json()[0]["current_balance"] == "100.00"
