from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_wealth_router_savings_investments_and_net_worth(client: TestClient) -> None:
    headers, _ = register_and_get_headers(client, email="wealth@example.com")
    g = client.post(
        "/api/wealth/savings-goals",
        headers=headers,
        json={"name": "Emergency Fund", "goal_type": "prudent_reserve", "target_amount": "4000.00", "current_amount": "1000.00"},
    )
    assert g.status_code == 201

    inv = client.post(
        "/api/wealth/investments",
        headers=headers,
        json={
            "account_name": "Brokerage",
            "asset_class": "etf",
            "ticker_or_label": "VOO",
            "current_value": "5000.00",
            "expected_annual_return_pct": "7.00",
            "monthly_contribution": "200.00",
        },
    )
    assert inv.status_code == 201

    fc = client.get("/api/wealth/investments/forecast?years=15", headers=headers)
    assert fc.status_code == 200
    assert len(fc.json()["timeline"]) == 15

    nw = client.get("/api/wealth/net-worth", headers=headers)
    assert nw.status_code == 200
    assert nw.json()["net_worth"] == "6000.00"
