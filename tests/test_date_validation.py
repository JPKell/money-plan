from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.utils.date_validation import allowed_date_bounds, validate_allowed_date
from tests.conftest import register_and_get_headers


def test_allowed_date_bounds_and_leap_day() -> None:
    min_d, max_d = allowed_date_bounds(date(2024, 2, 29))
    assert min_d == date(2019, 2, 28)
    assert max_d == date(2054, 2, 28)

    today = date.today()
    assert validate_allowed_date(today) == today

    with pytest.raises(ValueError, match="out of range"):
        validate_allowed_date(date(8, 6, 15))

    with pytest.raises(ValueError, match="out of range"):
        validate_allowed_date(date(today.year - 6, 1, 1))

    with pytest.raises(ValueError, match="out of range"):
        validate_allowed_date(date(today.year + 31, 1, 1))


def test_api_rejects_out_of_range_dates_across_domains(client: TestClient) -> None:
    headers, _ = register_and_get_headers(
        client, email="datecheck@example.com", display_name="Date Check"
    )
    today = date.today()
    too_old = date(today.year - 6, 6, 15).isoformat()
    too_far = date(today.year + 31, 6, 15).isoformat()
    valid_future = date(today.year + 25, 6, 15).isoformat()
    valid_past = date(today.year - 4, 6, 15).isoformat()

    # Typo year 0008 rejected on transaction create
    bad_typo = client.post(
        "/api/spending-plan/transactions",
        headers=headers,
        json={"date": "0008-06-15", "amount": "5.76", "merchant": "Value Village"},
    )
    assert bad_typo.status_code == 422

    # > 5 years past rejected
    bad_old = client.post(
        "/api/spending-plan/transactions",
        headers=headers,
        json={"date": too_old, "amount": "12.00", "merchant": "Old Store"},
    )
    assert bad_old.status_code == 422

    # > 30 years future rejected
    bad_far = client.post(
        "/api/spending-plan/transactions",
        headers=headers,
        json={"date": too_far, "amount": "12.00", "merchant": "Far Future"},
    )
    assert bad_far.status_code == 422

    # Valid past (-4y) and valid future (+25y) accepted
    ok_past = client.post(
        "/api/spending-plan/transactions",
        headers=headers,
        json={"date": valid_past, "amount": "12.00", "merchant": "Valid Past"},
    )
    assert ok_past.status_code == 201
    tx_id = ok_past.json()["id"]

    # Patching transaction to invalid date also rejected
    bad_patch = client.patch(
        f"/api/spending-plan/transactions/{tx_id}",
        headers=headers,
        json={"date": "0008-06-15"},
    )
    assert bad_patch.status_code == 422

    # Paycheck and credit score reject out-of-range dates too
    assert (
        client.post(
            "/api/income/paychecks",
            headers=headers,
            json={"pay_date": too_old, "net_amount": "1000.00"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/credit-scores",
            headers=headers,
            json={"recorded_date": too_far, "score": 720},
        ).status_code
        == 422
    )

    # Savings goal up to 30 years forward accepted, >30 years rejected
    assert (
        client.post(
            "/api/wealth/savings-goals",
            headers=headers,
            json={"name": "Retirement Buffer", "target_amount": "50000.00", "target_date": valid_future},
        ).status_code
        == 201
    )
    assert (
        client.post(
            "/api/wealth/savings-goals",
            headers=headers,
            json={"name": "Too Far Goal", "target_amount": "50000.00", "target_date": too_far},
        ).status_code
        == 422
    )
