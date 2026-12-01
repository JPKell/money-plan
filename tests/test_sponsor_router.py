from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_sponsor_router_invite_accept_permissions_and_revoke(client: TestClient) -> None:
    h_sponsee, sponsee = register_and_get_headers(
        client, email="sp_api_sponsee@example.com", display_name="Sponsee", role="sponsee"
    )
    h_sponsor, _ = register_and_get_headers(
        client, email="sp_api_sponsor@example.com", display_name="Sponsor", role="sponsor"
    )

    # Denied before link
    denied = client.get(f"/api/sponsor/sponsees/{sponsee['id']}/summary?month_year=2026-11", headers=h_sponsor)
    assert denied.status_code == 403

    inv = client.post(
        "/api/sponsor/invites",
        headers=h_sponsee,
        json={"share_abstinence": True, "share_prg": False},
    )
    assert inv.status_code == 201
    token = inv.json()["invite_token"]
    link_id = inv.json()["id"]

    acc = client.post("/api/sponsor/invites/accept", headers=h_sponsor, json={"invite_token": token})
    assert acc.status_code == 200
    assert acc.json()["status"] == "active"

    ok = client.get(f"/api/sponsor/sponsees/{sponsee['id']}/summary?month_year=2026-11", headers=h_sponsor)
    assert ok.status_code == 200
    assert ok.json()["abstinence"] is not None
    assert ok.json()["prg_solvency"] is None

    rev = client.post(f"/api/sponsor/links/{link_id}/revoke", headers=h_sponsee)
    assert rev.status_code == 200
    assert rev.json()["status"] == "revoked"

    denied_after = client.get(
        f"/api/sponsor/sponsees/{sponsee['id']}/summary?month_year=2026-11", headers=h_sponsor
    )
    assert denied_after.status_code == 403
