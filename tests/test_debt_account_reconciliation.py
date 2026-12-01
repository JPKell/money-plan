from fastapi.testclient import TestClient

from tests.conftest import register_and_get_headers


def test_debt_and_account_reconciliation_and_transaction_history(client: TestClient) -> None:
    headers, _ = register_and_get_headers(
        client, email="reconcile@example.com", display_name="Reconcile User"
    )

    # 1. Create a checking account
    chk_res = client.post(
        "/api/accounts",
        headers=headers,
        json={
            "name": "BMO Chequing",
            "account_type": "checking",
            "institution": "BMO",
            "current_balance": "3000.00",
        },
    )
    assert chk_res.status_code == 201
    chk_id = chk_res.json()["id"]
    assert chk_res.json()["linked_debt_id"] is None

    # 2. Create a credit card debt -> automatically creates & links a PaymentAccount
    debt_res = client.post(
        "/api/pressure-relief/debts",
        headers=headers,
        json={
            "creditor_name": "MBNA Mastercard",
            "debt_type": "credit_card",
            "balance": "1000.00",
            "apr": "21.99",
            "min_payment": "35.00",
            "planned_payment": "250.00",
        },
    )
    assert debt_res.status_code == 201
    debt = debt_res.json()
    debt_id = debt["id"]
    card_acc_id = debt["payment_account_id"]
    assert card_acc_id is not None

    accounts = client.get("/api/accounts?include_inactive=true", headers=headers).json()
    card_acc = next(a for a in accounts if a["id"] == card_acc_id)
    assert card_acc["name"] == "MBNA Mastercard"
    assert card_acc["current_balance"] == "1000.00"
    assert card_acc["linked_debt_id"] == debt_id

    # 3. Log an Outflow expense on the linked credit card -> increases BOTH account and debt, tracked in debt history
    exp_res = client.post(
        "/api/spending-plan/transactions",
        headers=headers,
        json={
            "date": "2026-11-10",
            "amount": "150.00",
            "merchant": "Costco",
            "payment_method": "credit_card",
            "payment_account_id": card_acc_id,
        },
    )
    assert exp_res.status_code == 201
    exp_tx = exp_res.json()
    assert exp_tx["debt_id"] == debt_id
    assert exp_tx["transaction_kind"] == "expense"

    debts_after_exp = client.get("/api/pressure-relief/debts?include_closed=true", headers=headers).json()
    assert next(d for d in debts_after_exp if d["id"] == debt_id)["balance"] == "1150.00"
    accounts_after_exp = client.get("/api/accounts?include_inactive=true", headers=headers).json()
    assert next(a for a in accounts_after_exp if a["id"] == card_acc_id)["current_balance"] == "1150.00"

    # 4. Make a payment against the debt from BMO Chequing -> reduces checking, reduces BOTH debt & linked card account
    pay_res = client.post(
        f"/api/pressure-relief/debts/{debt_id}/payments",
        headers=headers,
        json={
            "amount": "400.00",
            "payment_date": "2026-11-15",
            "payment_method": "bank_transfer",
            "payment_account_id": chk_id,
            "notes": "Nov payment",
        },
    )
    assert pay_res.status_code == 201
    pay_tx_id = pay_res.json()["transaction_id"]
    assert pay_res.json()["new_balance"] == "750.00"

    accounts_after_pay = client.get("/api/accounts?include_inactive=true", headers=headers).json()
    assert next(a for a in accounts_after_pay if a["id"] == chk_id)["current_balance"] == "2600.00"
    assert next(a for a in accounts_after_pay if a["id"] == card_acc_id)["current_balance"] == "750.00"

    # 5. Add interest on the Debts page -> increases BOTH debt & linked card account
    int_res = client.post(
        f"/api/pressure-relief/debts/{debt_id}/interest",
        headers=headers,
        json={"amount": "12.50", "charge_date": "2026-11-28", "notes": "Monthly interest"},
    )
    assert int_res.status_code == 201
    assert int_res.json()["new_balance"] == "762.50"

    accounts_after_int = client.get("/api/accounts?include_inactive=true", headers=headers).json()
    assert next(a for a in accounts_after_int if a["id"] == card_acc_id)["current_balance"] == "762.50"

    # 6. Debt transaction history returns all 3 entries (expense charge, payment, interest)
    history_res = client.get(
        "/api/pressure-relief/debts/transactions",
        headers=headers,
        params={"debt_id": debt_id},
    )
    assert history_res.status_code == 200
    history = history_res.json()
    assert len(history) == 3
    kinds = {h["transaction_kind"] for h in history}
    assert kinds == {"expense", "debt_payment", "debt_interest"}

    # 7. Deleting the payment transaction reverses BOTH checking and debt/card balances
    del_res = client.delete(f"/api/spending-plan/transactions/{pay_tx_id}", headers=headers)
    assert del_res.status_code == 204
    debts_after_del = client.get("/api/pressure-relief/debts?include_closed=true", headers=headers).json()
    assert next(d for d in debts_after_del if d["id"] == debt_id)["balance"] == "1162.50"
    accounts_after_del = client.get("/api/accounts?include_inactive=true", headers=headers).json()
    assert next(a for a in accounts_after_del if a["id"] == chk_id)["current_balance"] == "3000.00"
    assert next(a for a in accounts_after_del if a["id"] == card_acc_id)["current_balance"] == "1162.50"

    # 8. Creating a $0 credit card via Accounts creates a paid_off Debt linked to it
    zero_cc = client.post(
        "/api/accounts",
        headers=headers,
        json={
            "name": "BMO Mastercard",
            "account_type": "credit_card",
            "current_balance": "0.00",
            "credit_limit": "5400.00",
        },
    )
    assert zero_cc.status_code == 201
    assert zero_cc.json()["linked_debt_id"] is not None
    all_debts = client.get("/api/pressure-relief/debts?include_closed=true", headers=headers).json()
    bmo_debt = next(d for d in all_debts if d["id"] == zero_cc.json()["linked_debt_id"])
    assert bmo_debt["status"] == "paid_off"
    assert bmo_debt["balance"] == "0.00"
