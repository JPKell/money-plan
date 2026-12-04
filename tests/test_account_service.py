from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.repositories.account_repository import AccountRepository
from app.repositories.debt_repository import DebtRepository
from app.repositories.user_repository import UserRepository
from app.schemas.account import PaymentAccountCreate, PaymentAccountUpdate
from app.services.account_service import AccountService
from app.utils.errors import AuthorizationError, NotFoundError


def test_account_service_crud_balance_adjustment_and_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="acct_s1@example.com", display_name="S1", password_hash="scrypt$a$b")
    u2 = users.create(email="acct_s2@example.com", display_name="S2", password_hash="scrypt$a$b")

    svc = AccountService(AccountRepository(db_session))
    checking = svc.create_account(
        u1.id,
        u1.id,
        PaymentAccountCreate(
            name="TD Chequing",
            account_type="checking",
            institution="TD",
            last_four="4102",
            current_balance=Decimal("1000.00"),
        ),
    )
    card = svc.create_account(
        u1.id,
        u1.id,
        PaymentAccountCreate(
            name="Visa Card",
            account_type="credit_card",
            current_balance=Decimal("200.00"),
            credit_limit=Decimal("3000.00"),
        ),
    )

    after_debit = svc.apply_expense_to_account(u1.id, checking.id, Decimal("125.50"))
    assert after_debit.current_balance == Decimal("874.50")

    after_credit = svc.apply_expense_to_account(u1.id, card.id, Decimal("50.00"))
    assert after_credit.current_balance == Decimal("250.00")

    prepaid_cc = svc.create_account(
        u1.id,
        u1.id,
        PaymentAccountCreate(
            name="KOHO Prepaid Visa",
            account_type="prepaid_credit_card",
            current_balance=Decimal("300.00"),
        ),
    )
    after_prepaid_cc = svc.apply_expense_to_account(u1.id, prepaid_cc.id, Decimal("45.00"))
    assert after_prepaid_cc.account_type == "prepaid_credit_card"
    assert after_prepaid_cc.current_balance == Decimal("255.00")

    reversed_prepaid_cc = svc.reverse_expense_from_account(u1.id, prepaid_cc.id, Decimal("45.00"))
    assert reversed_prepaid_cc is not None
    assert reversed_prepaid_cc.current_balance == Decimal("300.00")

    updated = svc.update_account(
        u1.id, u1.id, checking.id, PaymentAccountUpdate(current_balance=Decimal("900.00"))
    )
    assert updated.current_balance == Decimal("900.00")

    with pytest.raises(AuthorizationError):
        svc.list_accounts(u2.id, u1.id)


def test_account_service_apply_and_reverse_income_syncs_balances_and_linked_debt(
    db_session: Session,
) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="acct_inc1@example.com", display_name="I1", password_hash="scrypt$a$b")
    u2 = users.create(email="acct_inc2@example.com", display_name="I2", password_hash="scrypt$a$b")

    svc = AccountService(AccountRepository(db_session))
    debt_repo = DebtRepository(db_session)

    checking = svc.create_account(
        u1.id,
        u1.id,
        PaymentAccountCreate(
            name="Main Chequing",
            account_type="checking",
            current_balance=Decimal("500.00"),
        ),
    )
    card = svc.create_account(
        u1.id,
        u1.id,
        PaymentAccountCreate(
            name="Credit Card",
            account_type="credit_card",
            current_balance=Decimal("300.00"),
            credit_limit=Decimal("2000.00"),
        ),
    )

    after_deposit = svc.apply_income_to_account(u1.id, checking.id, Decimal("1250.50"))
    assert after_deposit.current_balance == Decimal("1750.50")

    after_reverse = svc.reverse_income_from_account(u1.id, checking.id, Decimal("250.50"))
    assert after_reverse is not None
    assert after_reverse.current_balance == Decimal("1500.00")

    # Income applied to a credit card reduces balance owed and syncs linked debt to paid_off
    after_cc_income = svc.apply_income_to_account(u1.id, card.id, Decimal("300.00"))
    assert after_cc_income.current_balance == Decimal("0.00")
    linked_debt = debt_repo.get_debt_by_account_id(u1.id, card.id)
    assert linked_debt is not None
    assert linked_debt.balance == Decimal("0.00")
    assert linked_debt.status == "paid_off"

    # Reversing income on a credit card restores balance owed and re-activates linked debt
    after_cc_rev = svc.reverse_income_from_account(u1.id, card.id, Decimal("120.00"))
    assert after_cc_rev is not None
    assert after_cc_rev.current_balance == Decimal("120.00")
    linked_debt = debt_repo.get_debt_by_account_id(u1.id, card.id)
    assert linked_debt is not None
    assert linked_debt.balance == Decimal("120.00")
    assert linked_debt.status == "active"

    # Cross-tenant isolation and missing account handling
    with pytest.raises(NotFoundError):
        svc.apply_income_to_account(u2.id, checking.id, Decimal("50.00"))
    assert svc.reverse_income_from_account(u1.id, "non-existent-id", Decimal("50.00")) is None
