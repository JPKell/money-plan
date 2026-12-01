"""
Purpose: Verify tenant isolation, frequency/prefix ranking, wildcard escaping, and cross-table suggestions in SuggestionService.
Role: test
Patterns: contract-first-test
Tests: tests/test_suggestion_service.py
Invariants: Tenant isolation is strictly enforced; wildcard characters in search queries are safely escaped.
"""

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.repositories.account_repository import AccountRepository
from app.repositories.debt_repository import DebtRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.investment_repository import InvestmentRepository
from app.repositories.recurring_payment_repository import RecurringPaymentRepository
from app.repositories.savings_repository import SavingsRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.repositories.suggestion_repository import SuggestionRepository
from app.repositories.user_repository import UserRepository
from app.schemas.account import PaymentAccountCreate
from app.schemas.income import GigJobCreate, IncomeSourceCreate
from app.schemas.pressure_relief import DebtCreate
from app.schemas.recurring_payment import RecurringPaymentCreate
from app.schemas.savings_investments import InvestmentHoldingCreate
from app.schemas.spending_plan import SpendingPlanUpsert, TransactionCreate
from app.services.account_service import AccountService
from app.services.debt_service import DebtService
from app.services.income_service import IncomeService
from app.services.investment_service import InvestmentService
from app.services.recurring_payment_service import RecurringPaymentService
from app.services.spending_plan_service import SpendingPlanService
from app.services.suggestion_service import SuggestionService
from app.utils.errors import AuthorizationError


def test_suggestion_service_ranks_merchants_filters_fields_and_enforces_tenant_isolation(
    db_session: Session,
) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="sugg1@example.com", display_name="User 1", password_hash="x")
    u2 = users.create(email="sugg2@example.com", display_name="User 2", password_hash="x")

    income_svc = IncomeService(IncomeRepository(db_session))
    plan_repo = SpendingPlanRepository(db_session)
    plan_svc = SpendingPlanService(plan_repo, income_svc)
    acc_repo = AccountRepository(db_session)
    acc_svc = AccountService(acc_repo)
    rec_svc = RecurringPaymentService(
        RecurringPaymentRepository(db_session), plan_svc, acc_repo
    )
    debt_repo = DebtRepository(db_session)
    debt_svc = DebtService(debt_repo, income_svc, plan_repo)
    inv_svc = InvestmentService(
        InvestmentRepository(db_session), SavingsRepository(db_session), debt_repo
    )
    sugg_svc = SuggestionService(SuggestionRepository(db_session))

    plan = plan_svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-11"))
    groceries = next(c for c in plan.categories if "Groceries" in c.name)
    other_cat = next(c for c in plan.categories if c.id != groceries.id)

    # User 1 transactions: Walmart 2x earlier in Groceries, then 1x later in other_cat -> last category is other_cat
    for d, cat_id, merch, note in [
        (date(2026, 11, 2), groceries.id, "Walmart", "Weekly food run"),
        (date(2026, 11, 9), groceries.id, "Walmart", "Weekly food run"),
        (date(2026, 11, 15), other_cat.id, "Walmart", "Latest trip"),
        (date(2026, 11, 10), groceries.id, "Walgreens", "Pharmacy"),
        (date(2026, 11, 11), groceries.id, "Whole Foods", "recurring_id:abc-123 | internal"),
    ]:
        plan_svc.create_transaction(
            u1.id,
            u1.id,
            TransactionCreate(
                category_id=cat_id,
                date=d,
                amount=Decimal("25.00"),
                merchant=merch,
                notes=note,
            ),
        )

    # User 1 recurring bill
    rec_svc.create_payment(
        u1.id,
        u1.id,
        RecurringPaymentCreate(
            name="Water Utility",
            amount=Decimal("60.00"),
            due_day=15,
            notes="City water bill",
        ),
    )

    # User 2 private merchant that must never leak to User 1
    plan_u2 = plan_svc.upsert_plan(u2.id, u2.id, SpendingPlanUpsert(month_year="2026-11"))
    plan_svc.create_transaction(
        u2.id,
        u2.id,
        TransactionCreate(
            category_id=plan_u2.categories[0].id,
            date=date(2026, 11, 3),
            amount=Decimal("50.00"),
            merchant="Walmart Secret U2",
        ),
    )

    # Prefix + frequency ranking for "wal" -> all (merchant, category) combos for Walmart first (most recent category on top), then Walgreens
    merch_res = sugg_svc.get_suggestions(u1.id, u1.id, field="merchant", query="wal", limit=10)
    pairs = [(i.value, i.hint, i.count) for i in merch_res.items]
    assert pairs == [
        ("Walmart", other_cat.name, 1),
        ("Walmart", groceries.name, 2),
        ("Walgreens", groceries.name, 1),
    ]
    assert "Walmart Secret U2" not in [i.value for i in merch_res.items]

    # Empty query returns top merchants including recurring bill names
    top_merch = sugg_svc.get_suggestions(u1.id, u1.id, field="merchant", query="", limit=10)
    assert "Water Utility" in [i.value for i in top_merch.items]

    # Notes exclude internal recurring_id system prefixes
    notes_res = sugg_svc.get_suggestions(
        u1.id, u1.id, field="transaction_notes", query="", limit=10
    )
    note_vals = [i.value for i in notes_res.items]
    assert "Weekly food run" in note_vals
    assert all(not n.startswith("recurring_id:") for n in note_vals)

    # Wildcard characters in query do not match unrelated entries
    pct_res = sugg_svc.get_suggestions(u1.id, u1.id, field="merchant", query="%", limit=10)
    assert pct_res.items == []

    # Other domain fields: gig_label, institution, creditor_name, investment_account, investment_ticker
    src = income_svc.create_source(
        u1.id,
        u1.id,
        IncomeSourceCreate(name="Freelance Studio", pay_structure="gig_bit_work"),
    )
    income_svc.record_gig_job(
        u1.id,
        u1.id,
        GigJobCreate(
            income_source_id=src.id,
            job_date=date(2026, 11, 5),
            label="DoorDash Delivery",
            net_amount=Decimal("85.00"),
        ),
    )
    acc_svc.create_account(
        u1.id,
        u1.id,
        PaymentAccountCreate(name="Main Chequing", institution="Tangerine"),
    )
    debt_svc.create_debt(
        u1.id,
        u1.id,
        DebtCreate(creditor_name="Chase Sapphire", balance=Decimal("1200.00")),
    )
    inv_svc.create_holding(
        u1.id,
        u1.id,
        InvestmentHoldingCreate(
            account_name="Wealthsimple TFSA",
            asset_class="etf",
            ticker_or_label="XEQT",
            current_value=Decimal("5000.00"),
            expected_annual_return_pct=Decimal("7.00"),
        ),
    )

    assert [
        i.value for i in sugg_svc.get_suggestions(u1.id, u1.id, field="gig_label", query="door").items
    ] == ["DoorDash Delivery"]
    assert [
        i.value
        for i in sugg_svc.get_suggestions(u1.id, u1.id, field="income_source_name", query="free").items
    ] == ["Freelance Studio"]
    assert [
        i.value
        for i in sugg_svc.get_suggestions(u1.id, u1.id, field="institution", query="tang").items
    ] == ["Tangerine"]
    assert [
        i.value
        for i in sugg_svc.get_suggestions(u1.id, u1.id, field="creditor_name", query="chase").items
    ] == ["Chase Sapphire"]
    assert [
        i.value
        for i in sugg_svc.get_suggestions(u1.id, u1.id, field="investment_account", query="tfsa").items
    ] == ["Wealthsimple TFSA"]
    assert [
        i.value
        for i in sugg_svc.get_suggestions(u1.id, u1.id, field="investment_ticker", query="xe").items
    ] == ["XEQT"]

    # Strict tenant boundary
    with pytest.raises(AuthorizationError):
        sugg_svc.get_suggestions(u2.id, u1.id, field="merchant", query="wal")


def test_suggestion_service_lists_and_merges_merchants_with_tenant_isolation(
    db_session: Session,
) -> None:
    users = UserRepository(db_session)
    u1 = users.create(email="merge1@example.com", display_name="Merge 1", password_hash="x")
    u2 = users.create(email="merge2@example.com", display_name="Merge 2", password_hash="x")

    income_svc = IncomeService(IncomeRepository(db_session))
    plan_repo = SpendingPlanRepository(db_session)
    plan_svc = SpendingPlanService(plan_repo, income_svc)
    acc_repo = AccountRepository(db_session)
    rec_svc = RecurringPaymentService(
        RecurringPaymentRepository(db_session), plan_svc, acc_repo
    )
    sugg_svc = SuggestionService(SuggestionRepository(db_session))

    apr = plan_svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-04"))
    may = plan_svc.upsert_plan(u1.id, u1.id, SpendingPlanUpsert(month_year="2026-05"))
    apr_groc = next(c for c in apr.categories if "Groceries" in c.name)
    may_groc = next(c for c in may.categories if "Groceries" in c.name)

    plan_svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            category_id=apr_groc.id,
            date=date(2026, 4, 5),
            amount=Decimal("40.00"),
            merchant="Wallmart",
        ),
    )
    plan_svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            category_id=may_groc.id,
            date=date(2026, 5, 6),
            amount=Decimal("55.00"),
            merchant="walmart",
        ),
    )
    plan_svc.create_transaction(
        u1.id,
        u1.id,
        TransactionCreate(
            category_id=may_groc.id,
            date=date(2026, 5, 10),
            amount=Decimal("60.00"),
            merchant="Walmart",
        ),
    )
    rec_svc.create_payment(
        u1.id,
        u1.id,
        RecurringPaymentCreate(name="Wallmart", amount=Decimal("10.00"), due_day=12),
    )

    # User 2 has same typo "Wallmart" — must NOT be modified by User 1's merge
    u2_plan = plan_svc.upsert_plan(u2.id, u2.id, SpendingPlanUpsert(month_year="2026-05"))
    plan_svc.create_transaction(
        u2.id,
        u2.id,
        TransactionCreate(
            category_id=u2_plan.categories[0].id,
            date=date(2026, 5, 8),
            amount=Decimal("20.00"),
            merchant="Wallmart",
        ),
    )

    # Exact distinct spellings listed for User 1
    listed = sugg_svc.list_merchants(u1.id, u1.id)
    by_name = {m.name: m for m in listed}
    assert set(by_name.keys()) == {"Walmart", "Wallmart", "walmart"}
    assert by_name["Wallmart"].transaction_count == 1
    assert by_name["Wallmart"].recurring_count == 1

    # Merge "Wallmart" + "walmart" -> "Walmart"
    from app.schemas.suggestion import MerchantMergeRequest

    result = sugg_svc.merge_merchants(
        u1.id,
        u1.id,
        MerchantMergeRequest(
            source_names=["Wallmart", "walmart"],
            target_name="Walmart",
            include_recurring=True,
        ),
    )
    assert result.target_name == "Walmart"
    assert result.transactions_updated == 2
    assert result.recurring_updated == 1

    after = sugg_svc.list_merchants(u1.id, u1.id)
    assert len(after) == 1
    assert after[0].name == "Walmart"
    assert after[0].transaction_count == 3
    assert after[0].recurring_count == 1

    # User 2's "Wallmart" remained completely untouched
    u2_after = sugg_svc.list_merchants(u2.id, u2.id)
    assert [m.name for m in u2_after] == ["Wallmart"]

    with pytest.raises(AuthorizationError):
        sugg_svc.merge_merchants(
            u2.id,
            u1.id,
            MerchantMergeRequest(source_names=["Walmart"], target_name="Hacked"),
        )
