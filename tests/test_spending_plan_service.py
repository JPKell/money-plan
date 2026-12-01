from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.repositories.account_repository import AccountRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.repositories.user_repository import UserRepository
from app.schemas.account import PaymentAccountCreate
from app.schemas.income import IncomeSourceCreate
from app.schemas.spending_plan import (
    BudgetCategoryCreate,
    BudgetCategoryUpdate,
    ReceiptConfirmRequest,
    ReceiptUploadRequest,
    SpendingPlanUpsert,
    TransactionCreate,
    TransactionUpdate,
)
from app.services.account_service import AccountService
from app.services.income_service import IncomeService
from app.services.spending_plan_service import SpendingPlanService
from app.utils.errors import AuthorizationError


def test_spending_plan_presets_removal_archiving_receipts_and_isolation(
    db_session: Session,
) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="plan_a@example.com", display_name="A", password_hash="scrypt$a$b")
    u2 = users.create(email="plan_b@example.com", display_name="B", password_hash="scrypt$a$b")

    income_svc = IncomeService(IncomeRepository(db_session))
    income_svc.create_source(
        u1.id,
        u1.id,
        IncomeSourceCreate(
            name="Salary", pay_structure="fixed_monthly", fixed_monthly_amount=Decimal("4500.00")
        ),
    )

    svc = SpendingPlanService(SpendingPlanRepository(db_session), income_svc)
    plan = svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-11"))
    assert plan.effective_monthly_income == Decimal("4500.00")
    assert len(plan.categories) >= 20

    # Rename & allocate Housing
    housing = next(c for c in plan.categories if "Housing" in c.name)
    svc.update_category(
        u1.id,
        u1.id,
        housing.id,
        BudgetCategoryUpdate(name="Apartment Rent", planned_amount=Decimal("1600.00")),
    )

    # Soft-archive unused Pet Care preset (kept inactive for u1 so history stays consistent)
    pet = next(c for c in plan.categories if "Pet Care" in c.name)
    del_unused = svc.remove_category(u1.id, u1.id, pet.id)
    assert del_unused.action == "archived"

    # Soft-archive Groceries after recording a transaction against it
    groceries = next(c for c in plan.categories if c.name == "Groceries")
    svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            category_id=groceries.id,
            date=date(2026, 11, 8),
            amount=Decimal("85.50"),
            merchant="Local Co-op",
        ),
    )
    del_used = svc.remove_category(u1.id, u1.id, groceries.id)
    assert del_used.action == "archived"

    # Add custom sub-category under Apartment Rent
    custom = svc.add_category(
        u1.id,
        u1.id,
        BudgetCategoryCreate(
            plan_id=plan.id,
            parent_category_id=housing.id,
            name="Parking Stall",
            type="fixed_essential",
            planned_amount=Decimal("100.00"),
        ),
    )
    assert custom.parent_category_id == housing.id

    refreshed = svc.get_plan(u1.id, u1.id, "2026-11")
    assert refreshed.fixed_essentials_total == Decimal("1700.00")
    assert refreshed.unallocated_surplus == Decimal("2800.00")

    # Receipt extraction -> pending_confirmation -> confirm commits ledger transaction
    receipt = svc.extract_receipt(
        u1.id,
        u1.id,
        ReceiptUploadRequest(file_name="pharmacy_visit.jpg", plan_id=plan.id),
    )
    assert receipt.extraction_status == "pending_confirmation"
    med_cat = next(c for c in refreshed.categories if "Pharmacy" in c.name)
    tx = svc.confirm_receipt(
        u1.id,
        u1.id,
        receipt.id,
        ReceiptConfirmRequest(
            category_id=med_cat.id,
            date=date(2026, 11, 12),
            amount=Decimal("24.80"),
            merchant="Neighborhood Pharmacy",
        ),
    )
    assert tx.receipt_id == receipt.id

    # Cross-tenant boundary check
    with pytest.raises(AuthorizationError):
        svc.get_plan(u2.id, u1.id, "2026-11")


def test_cross_month_transaction_resolves_to_transaction_date_month_category(
    db_session: Session,
) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="cross_month@example.com", display_name="CM", password_hash="scrypt$a$b")

    income_svc = IncomeService(IncomeRepository(db_session))
    svc = SpendingPlanService(SpendingPlanRepository(db_session), income_svc)

    # User is viewing April 2026
    april_plan = svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-04"))
    april_groceries = next(c for c in april_plan.categories if c.name == "Groceries")
    april_custom = svc.add_category(
        u1.id,
        u1.id,
        BudgetCategoryCreate(
            plan_id=april_plan.id,
            name="Music Lessons",
            type="variable",
            planned_amount=Decimal("120.00"),
        ),
    )

    # While April is selected, user logs May expenses using April's category IDs
    may_tx_preset = svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            category_id=april_groceries.id,
            date=date(2026, 5, 10),
            amount=Decimal("65.00"),
            merchant="May Market",
        ),
    )
    may_tx_custom = svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            category_id=april_custom.id,
            date=date(2026, 5, 12),
            amount=Decimal("120.00"),
            merchant="Piano Studio",
        ),
    )

    # Receipt confirmed with a May date while passing April's Groceries category ID
    receipt = svc.extract_receipt(
        u1.id,
        u1.id,
        ReceiptUploadRequest(file_name="grocery_may.jpg", plan_id=april_plan.id),
    )
    may_tx_receipt = svc.confirm_receipt(
        u1.id,
        u1.id,
        receipt.id,
        ReceiptConfirmRequest(
            category_id=april_groceries.id,
            date=date(2026, 5, 14),
            amount=Decimal("42.50"),
            merchant="May Co-op",
        ),
    )

    # When switching to May, May's plan has matching categories and all May transactions link to May
    may_plan = svc.get_plan(u1.id, u1.id, "2026-05")
    may_groceries = next(c for c in may_plan.categories if c.name == "Groceries")
    may_custom = next(c for c in may_plan.categories if c.name == "Music Lessons")

    assert may_groceries.id != april_groceries.id
    assert may_tx_preset.category_id == may_groceries.id
    assert may_tx_preset.category_name == "Groceries"
    assert may_tx_custom.category_id == may_custom.id
    assert may_tx_custom.category_name == "Music Lessons"
    assert may_tx_receipt.category_id == may_groceries.id
    assert may_tx_receipt.category_name == "Groceries"

    # April query does not include May transactions; May query includes all three with category names
    april_txs = svc.list_transactions(
        u1.id, u1.id, start_date=date(2026, 4, 1), end_date=date(2026, 4, 30)
    )
    may_txs = svc.list_transactions(
        u1.id, u1.id, start_date=date(2026, 5, 1), end_date=date(2026, 5, 31)
    )
    assert april_txs == []
    assert len(may_txs) == 3
    assert {t.category_id for t in may_txs} == {may_groceries.id, may_custom.id}
    assert {t.category_name for t in may_txs} == {"Groceries", "Music Lessons"}


def test_custom_categories_carry_over_to_next_and_existing_future_months(
    db_session: Session,
) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="carryover@example.com", display_name="CO", password_hash="scrypt$a$b")

    income_svc = IncomeService(IncomeRepository(db_session))
    svc = SpendingPlanService(SpendingPlanRepository(db_session), income_svc)

    # Create April plan and add a custom category + nested subcategory
    april_plan = svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-04"))
    april_housing = next(c for c in april_plan.categories if "Housing" in c.name)
    svc.add_category(
        u1.id,
        u1.id,
        BudgetCategoryCreate(
            plan_id=april_plan.id,
            name="Subscriptions",
            type="variable",
            planned_amount=Decimal("45.00"),
            sort_order=101,
        ),
    )
    svc.add_category(
        u1.id,
        u1.id,
        BudgetCategoryCreate(
            plan_id=april_plan.id,
            parent_category_id=april_housing.id,
            name="Parking Stall",
            type="fixed_essential",
            planned_amount=Decimal("100.00"),
            sort_order=102,
        ),
    )

    # Opening May for the first time carries over active custom categories from April
    may_plan = svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-05"))
    may_names = {c.name for c in may_plan.categories}
    assert "Subscriptions" in may_names
    assert "Parking Stall" in may_names
    may_subs = next(c for c in may_plan.categories if c.name == "Subscriptions")
    may_parking = next(c for c in may_plan.categories if c.name == "Parking Stall")
    may_housing = next(c for c in may_plan.categories if "Housing" in c.name)
    assert may_subs.is_system_template is False
    assert may_subs.planned_amount == Decimal("0.00")
    assert may_parking.parent_category_id == may_housing.id

    # Adding a new custom category in April after May already exists propagates it to May
    svc.add_category(
        u1.id,
        u1.id,
        BudgetCategoryCreate(
            plan_id=april_plan.id,
            name="Gym Membership",
            type="variable",
            planned_amount=Decimal("60.00"),
        ),
    )
    may_refreshed = svc.get_plan(u1.id, u1.id, "2026-05")
    assert any(c.name == "Gym Membership" for c in may_refreshed.categories)

    # Deleting a custom category from May marks it inactive and does NOT resurrect it on refresh
    may_gym = next(c for c in may_refreshed.categories if c.name == "Gym Membership")
    del_res = svc.remove_category(u1.id, u1.id, may_gym.id)
    assert del_res.action == "archived"
    may_after_refresh = svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-05"))
    assert all(c.name != "Gym Membership" for c in may_after_refresh.categories)
    assert any(c.name == "Gym Membership" for c in may_after_refresh.archived_categories)

    # Inactive status is per-user only and carries forward to June for u1, while u2 still gets presets active
    u2 = users.create(email="other_user@example.com", display_name="U2", password_hash="scrypt$a$b")
    may_pet = next(c for c in may_after_refresh.categories if c.name == "Pet Care")
    svc.remove_category(u1.id, u1.id, may_pet.id)
    june_u1 = svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-06"))
    june_u2 = svc.upsert_plan(u2.id, u2.id, SpendingPlanUpsert(month_year="2026-06"))
    assert all(c.name != "Pet Care" for c in june_u1.categories)
    assert any(c.name == "Pet Care" for c in june_u1.archived_categories)
    assert any(c.name == "Pet Care" for c in june_u2.categories)

    # Restoring an inactive category makes it active again
    svc.update_category(u1.id, u1.id, may_gym.id, BudgetCategoryUpdate(is_archived=False))
    may_restored = svc.get_plan(u1.id, u1.id, "2026-05")
    assert any(c.name == "Gym Membership" for c in may_restored.categories)

    # Edit and completely delete a transaction
    may_groc = next(c for c in may_restored.categories if c.name == "Groceries")
    tx = svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            category_id=may_groc.id,
            date=date(2026, 5, 5),
            amount=Decimal("40.00"),
            merchant="Old Store",
        ),
    )
    edited = svc.update_transaction(
        u1.id,
        u1.id,
        tx.id,
        TransactionUpdate(amount=Decimal("55.00"), merchant="New Store"),
    )
    assert edited.amount == Decimal("55.00")
    assert edited.merchant == "New Store"
    assert edited.category_name == "Groceries"

    svc.delete_transaction(u1.id, u1.id, tx.id)
    assert (
        svc.list_transactions(
            u1.id, u1.id, start_date=date(2026, 5, 1), end_date=date(2026, 5, 31)
        )
        == []
    )


def test_find_duplicate_transactions_matches_case_insensitive_and_isolates_tenants(
    db_session: Session,
) -> None:
    """Duplicate lookup matches same user + date + amount + trimmed lowercase merchant across months."""
    user_repo = UserRepository(db_session)
    u1 = user_repo.create(
        email="dup-a@example.com",
        display_name="Dup A",
        password_hash="h",
        role="member",
        currency="CAD",
    )
    u2 = user_repo.create(
        email="dup-b@example.com",
        display_name="Dup B",
        password_hash="h",
        role="member",
        currency="CAD",
    )
    svc = SpendingPlanService(
        SpendingPlanRepository(db_session),
        IncomeService(IncomeRepository(db_session)),
    )
    plan = svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-05", seed_presets=True))
    groc = next(c for c in plan.categories if c.name == "Groceries")

    existing = svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            category_id=groc.id,
            date=date(2026, 5, 14),
            amount=Decimal("42.50"),
            merchant="Trader Joe's",
        ),
    )

    # Same date, amount, and merchant with different casing & outer whitespace -> matches
    dups = svc.find_duplicate_transactions(
        u1.id,
        u1.id,
        tx_date=date(2026, 5, 14),
        amount=Decimal("42.5"),
        merchant="  trader joe's ",
    )
    assert len(dups) == 1
    assert dups[0].id == existing.id
    assert dups[0].category_name == "Groceries"

    # Different date, different amount, or blank merchant -> no match
    assert (
        svc.find_duplicate_transactions(
            u1.id, u1.id, tx_date=date(2026, 5, 15), amount=Decimal("42.50"), merchant="Trader Joe's"
        )
        == []
    )
    assert (
        svc.find_duplicate_transactions(
            u1.id, u1.id, tx_date=date(2026, 5, 14), amount=Decimal("42.51"), merchant="Trader Joe's"
        )
        == []
    )
    assert (
        svc.find_duplicate_transactions(
            u1.id, u1.id, tx_date=date(2026, 5, 14), amount=Decimal("42.50"), merchant="   "
        )
        == []
    )

    # Strict tenant isolation: u2 never sees u1's transaction
    assert (
        svc.find_duplicate_transactions(
            u2.id, u2.id, tx_date=date(2026, 5, 14), amount=Decimal("42.50"), merchant="Trader Joe's"
        )
        == []
    )


def test_credit_card_defaults_to_unsecured_debt_and_prepaid_credit_card_does_not(
    db_session: Session,
) -> None:
    """Credit card expenses default to unsecured debt while prepaid credit cards default to False."""
    users = UserRepository(db_session)
    u1 = users.create(email="cc_defaults@example.com", display_name="CC", password_hash="scrypt$a$b")

    acc_svc = AccountService(AccountRepository(db_session))
    visa = acc_svc.create_account(
        u1.id,
        u1.id,
        PaymentAccountCreate(
            name="Visa Classic",
            account_type="credit_card",
            current_balance=Decimal("100.00"),
        ),
    )
    prepaid_cc = acc_svc.create_account(
        u1.id,
        u1.id,
        PaymentAccountCreate(
            name="KOHO Prepaid Mastercard",
            account_type="prepaid_credit_card",
            current_balance=Decimal("250.00"),
        ),
    )

    svc = SpendingPlanService(
        SpendingPlanRepository(db_session),
        IncomeService(IncomeRepository(db_session)),
    )

    # 1. payment_method="credit_card" defaults is_unsecured_debt to True
    tx_cc_method = svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            date=date(2026, 5, 15),
            amount=Decimal("40.00"),
            merchant="Coffee Shop",
            payment_method="credit_card",
        ),
    )
    assert tx_cc_method.is_unsecured_debt is True

    # 2. Linked credit_card account defaults is_unsecured_debt to True even if method omitted
    tx_cc_account = svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            date=date(2026, 5, 15),
            amount=Decimal("60.00"),
            merchant="Bookstore",
            payment_account_id=visa.id,
        ),
    )
    assert tx_cc_account.is_unsecured_debt is True

    # 3. Explicit False override is respected for credit_card
    tx_cc_override = svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            date=date(2026, 5, 15),
            amount=Decimal("20.00"),
            merchant="Reimbursed Work Lunch",
            payment_method="credit_card",
            is_unsecured_debt=False,
        ),
    )
    assert tx_cc_override.is_unsecured_debt is False

    # 4. prepaid_credit_card method and account default is_unsecured_debt to False
    tx_prepaid_method = svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            date=date(2026, 5, 15),
            amount=Decimal("30.00"),
            merchant="Online Order",
            payment_method="prepaid_credit_card",
        ),
    )
    assert tx_prepaid_method.is_unsecured_debt is False

    tx_prepaid_account = svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            date=date(2026, 5, 15),
            amount=Decimal("25.00"),
            merchant="Transit Reload",
            payment_method="prepaid_credit_card",
            payment_account_id=prepaid_cc.id,
        ),
    )
    assert tx_prepaid_account.is_unsecured_debt is False

    # 5. Receipt confirmation inherits the same defaults
    plan = svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-05"))
    r1 = svc.extract_receipt(
        u1.id, u1.id, ReceiptUploadRequest(file_name="r1.jpg", plan_id=plan.id)
    )
    tx_r1 = svc.confirm_receipt(
        u1.id,
        u1.id,
        r1.id,
        ReceiptConfirmRequest(
            date=date(2026, 5, 16),
            amount=Decimal("50.00"),
            merchant="Gas Station",
            payment_method="credit_card",
        ),
    )
    assert tx_r1.is_unsecured_debt is True

    r2 = svc.extract_receipt(
        u1.id, u1.id, ReceiptUploadRequest(file_name="r2.jpg", plan_id=plan.id)
    )
    tx_r2 = svc.confirm_receipt(
        u1.id,
        u1.id,
        r2.id,
        ReceiptConfirmRequest(
            date=date(2026, 5, 16),
            amount=Decimal("35.00"),
            merchant="Streaming",
            payment_method="prepaid_credit_card",
        ),
    )
    assert tx_r2.is_unsecured_debt is False
