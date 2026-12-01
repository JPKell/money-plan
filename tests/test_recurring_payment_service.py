"""
Purpose: Verify tenant isolation, CRUD, day clamping, and log-paid ledger integration for RecurringPaymentService.
Role: test
Patterns: contract-first-test
Tests: tests/test_recurring_payment_service.py
Invariants: All amounts use Decimal; due_day 31 clamps cleanly to shorter months; strictly tenant-scoped.
"""

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.repositories.account_repository import AccountRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.recurring_payment_repository import RecurringPaymentRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.repositories.user_repository import UserRepository
from app.schemas.account import PaymentAccountCreate
from app.schemas.recurring_payment import (
    RecurringPaymentCreate,
    RecurringPaymentLogRequest,
    RecurringPaymentUpdate,
)
from app.services.account_service import AccountService
from app.services.income_service import IncomeService
from app.services.recurring_payment_service import RecurringPaymentService
from app.services.spending_plan_service import SpendingPlanService
from app.utils.errors import AuthorizationError, NotFoundError


def test_recurring_payment_crud_clamping_log_paid_and_isolation(db_session: Session) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="rp1@example.com", display_name="RP1", password_hash="scrypt$a$b")
    u2 = users.create(email="rp2@example.com", display_name="RP2", password_hash="scrypt$a$b")

    acc_svc = AccountService(AccountRepository(db_session))
    chequing = acc_svc.create_account(
        u1.id,
        u1.id,
        PaymentAccountCreate(
            name="TD Chequing", account_type="checking", current_balance=Decimal("2000.00")
        ),
    )

    plan_svc = SpendingPlanService(
        SpendingPlanRepository(db_session), IncomeService(IncomeRepository(db_session))
    )
    svc = RecurringPaymentService(
        RecurringPaymentRepository(db_session), plan_svc, AccountRepository(db_session)
    )

    rent = svc.create_payment(
        u1.id,
        u1.id,
        RecurringPaymentCreate(
            name="Rent",
            amount=Decimal("1450.00"),
            due_day=31,
            category_name="Housing (Rent/Mortgage)",
            payment_method="e_transfer",
            payment_account_id=chequing.id,
            autopay=True,
            notes="Landlord",
        ),
    )
    assert rent.due_day == 31
    assert svc.list_payments(u2.id, u2.id) == []

    # Edit payment
    updated = svc.update_payment(
        u1.id,
        u1.id,
        rent.id,
        RecurringPaymentUpdate(amount=Decimal("1500.00"), autopay=False),
    )
    assert updated.amount == Decimal("1500.00")
    assert updated.autopay is False

    # Log paid in February 2026 -> due_day 31 clamps cleanly to 2026-02-28
    tx = svc.log_paid(
        u1.id,
        u1.id,
        rent.id,
        RecurringPaymentLogRequest(month_year="2026-02"),
    )
    assert tx.date == date(2026, 2, 28)
    assert tx.amount == Decimal("1500.00")
    assert tx.merchant == "Rent"
    assert tx.category_name == "Housing (Rent/Mortgage)"
    assert f"recurring_id:{rent.id}" in tx.notes
    assert acc_svc.list_accounts(u1.id, u1.id)[0].current_balance == Decimal("500.00")

    # Tenant isolation checks
    with pytest.raises(NotFoundError):
        svc.update_payment(u2.id, u2.id, rent.id, RecurringPaymentUpdate(name="Stolen"))
    with pytest.raises(AuthorizationError):
        svc.list_payments(u2.id, u1.id)

    # Delete recurring payment template
    svc.delete_payment(u1.id, u1.id, rent.id)
    assert svc.list_payments(u1.id, u1.id) == []
