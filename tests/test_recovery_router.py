from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_recovery_router_triggers_checkins_and_duplicate_conflict(client: TestClient) -> None:
    headers, _ = register_and_get_headers(client, email="rec_api@example.com")
    tr = client.post(
        "/api/recovery/triggers",
        headers=headers,
        json={"urge_intensity": 6, "emotions": ["stress"], "spent_money": False, "alternative_action": "Walk"},
    )
    assert tr.status_code == 201

    ck1 = client.post(
        "/api/recovery/checkins",
        headers=headers,
        json={"checkin_date": "2026-11-23", "is_abstinent": True, "reflection_note": "Zero debt"},
    )
    assert ck1.status_code == 201

    ck2 = client.post(
        "/api/recovery/checkins",
        headers=headers,
        json={"checkin_date": "2026-11-23", "is_abstinent": True},
    )
    assert ck2.status_code == 409
    assert ck2.json()["code"] == "DUPLICATE_DAILY_CHECKIN"

    st = client.get("/api/recovery/streaks?month_year=2026-11", headers=headers)
    assert st.status_code == 200
    assert st.json()["month_summary"]["abstinent_days"] == 1
