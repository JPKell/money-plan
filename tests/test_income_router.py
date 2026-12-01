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
