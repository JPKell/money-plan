"""
Purpose: Tenant-scoped SQLAlchemy repository for spending plans, budget categories, transactions, and receipts.
Role: repository
Patterns: repository-pattern
Tests: tests/test_spending_plan_repository.py
Invariants: Every read/write filters explicitly by user_id; category deletion checks transaction references.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import BudgetCategory, Receipt, SpendingPlan, Transaction


class SpendingPlanRepository:
    """Repository owning persistence for spending plans, categories, transactions, and receipts."""

    def __init__(self, db: Session) -> None:
        self._db = db

    def get_plan_by_month(self, user_id: str, month_year: str) -> SpendingPlan | None:
        """Fetch a user's spending plan for a specific YYYY-MM month."""
        stmt = select(SpendingPlan).where(
            SpendingPlan.user_id == user_id, SpendingPlan.month_year == month_year
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def get_plan_by_id(self, user_id: str, plan_id: str) -> SpendingPlan | None:
        """Fetch a spending plan by id only if owned by user_id."""
        stmt = select(SpendingPlan).where(
            SpendingPlan.id == plan_id, SpendingPlan.user_id == user_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def list_plans_after(self, user_id: str, month_year: str) -> list[SpendingPlan]:
        """List a user's existing spending plans for months strictly after month_year."""
        stmt = (
            select(SpendingPlan)
            .where(SpendingPlan.user_id == user_id, SpendingPlan.month_year > month_year)
            .order_by(SpendingPlan.month_year.asc())
        )
        return list(self._db.execute(stmt).scalars().all())

    def list_categories_before_month(
        self, user_id: str, month_year: str
    ) -> list[BudgetCategory]:
        """List all categories (active and archived) from plans before month_year, newest plan first."""
        stmt = (
            select(BudgetCategory)
            .join(SpendingPlan, BudgetCategory.plan_id == SpendingPlan.id)
            .where(
                BudgetCategory.user_id == user_id,
                SpendingPlan.user_id == user_id,
                SpendingPlan.month_year < month_year,
            )
            .order_by(
                SpendingPlan.month_year.desc(),
                BudgetCategory.sort_order.asc(),
                BudgetCategory.name.asc(),
            )
        )
        return list(self._db.execute(stmt).scalars().all())

    def list_custom_categories_before_month(
        self, user_id: str, month_year: str
    ) -> list[BudgetCategory]:
        """List active non-template categories from plans before month_year, newest plan first."""
        stmt = (
            select(BudgetCategory)
            .join(SpendingPlan, BudgetCategory.plan_id == SpendingPlan.id)
            .where(
                BudgetCategory.user_id == user_id,
                SpendingPlan.user_id == user_id,
                SpendingPlan.month_year < month_year,
                BudgetCategory.is_system_template.is_(False),
                BudgetCategory.is_archived.is_(False),
            )
            .order_by(
                SpendingPlan.month_year.desc(),
                BudgetCategory.sort_order.asc(),
                BudgetCategory.name.asc(),
            )
        )
        return list(self._db.execute(stmt).scalars().all())

    def create_plan(
        self,
        *,
        user_id: str,
        month_year: str,
        computed_monthly_net_income: Decimal,
        income_override_amount: Decimal | None,
        daily_limit: Decimal | None,
        weekly_limit: Decimal | None,
    ) -> SpendingPlan:
        """Insert a new monthly SpendingPlan record."""
        plan = SpendingPlan(
            user_id=user_id,
            month_year=month_year,
            computed_monthly_net_income=computed_monthly_net_income,
            income_override_amount=income_override_amount,
            daily_limit=daily_limit,
            weekly_limit=weekly_limit,
        )
        self._db.add(plan)
        self._db.commit()
        self._db.refresh(plan)
        return plan

    def update_plan(
        self,
        plan: SpendingPlan,
        *,
        computed_monthly_net_income: Decimal,
        income_override_amount: Decimal | None,
        daily_limit: Decimal | None,
        weekly_limit: Decimal | None,
    ) -> SpendingPlan:
        """Update an existing SpendingPlan's income snapshot and limits."""
        plan.computed_monthly_net_income = computed_monthly_net_income
        plan.income_override_amount = income_override_amount
        plan.daily_limit = daily_limit
        plan.weekly_limit = weekly_limit
        self._db.commit()
        self._db.refresh(plan)
        return plan

    def list_categories(
        self, user_id: str, plan_id: str, *, include_archived: bool = False
    ) -> list[BudgetCategory]:
        """List categories for a user's spending plan ordered by sort_order."""
        stmt = select(BudgetCategory).where(
            BudgetCategory.user_id == user_id, BudgetCategory.plan_id == plan_id
        )
        if not include_archived:
            stmt = stmt.where(BudgetCategory.is_archived.is_(False))
        stmt = stmt.order_by(BudgetCategory.sort_order.asc(), BudgetCategory.name.asc())
        return list(self._db.execute(stmt).scalars().all())

    def list_active_category_names(self, user_id: str, plan_id: str | None = None) -> list[str]:
        """Return active category names for a user (optionally scoped to one plan)."""
        stmt = select(BudgetCategory.name).where(
            BudgetCategory.user_id == user_id, BudgetCategory.is_archived.is_(False)
        )
        if plan_id is not None:
            stmt = stmt.where(BudgetCategory.plan_id == plan_id)
        stmt = stmt.order_by(BudgetCategory.sort_order.asc())
        return list(dict.fromkeys(self._db.execute(stmt).scalars().all()))

    def get_category(self, user_id: str, category_id: str) -> BudgetCategory | None:
        """Fetch a single category only if owned by user_id."""
        stmt = select(BudgetCategory).where(
            BudgetCategory.id == category_id, BudgetCategory.user_id == user_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def get_category_names_by_ids(
        self, user_id: str, category_ids: list[str]
    ) -> dict[str, str]:
        """Return a mapping of category_id -> category name scoped strictly to user_id."""
        if not category_ids:
            return {}
        stmt = select(BudgetCategory.id, BudgetCategory.name).where(
            BudgetCategory.user_id == user_id,
            BudgetCategory.id.in_(category_ids),
        )
        return {row[0]: row[1] for row in self._db.execute(stmt).all()}

    def create_category(
        self,
        *,
        user_id: str,
        plan_id: str,
        name: str,
        cat_type: str,
        planned_amount: Decimal = Decimal("0.00"),
        sort_order: int = 0,
        parent_category_id: str | None = None,
        is_system_template: bool = False,
    ) -> BudgetCategory:
        """Insert a single BudgetCategory record."""
        cat = BudgetCategory(
            user_id=user_id,
            plan_id=plan_id,
            parent_category_id=parent_category_id,
            name=name.strip(),
            type=cat_type,
            planned_amount=planned_amount,
            sort_order=sort_order,
            is_system_template=is_system_template,
            is_archived=False,
        )
        self._db.add(cat)
        self._db.commit()
        self._db.refresh(cat)
        return cat

    def bulk_create_categories(self, categories: list[BudgetCategory]) -> list[BudgetCategory]:
        """Insert a batch of preset BudgetCategory records atomically."""
        self._db.add_all(categories)
        self._db.commit()
        for cat in categories:
            self._db.refresh(cat)
        return categories

    def save_category(self, category: BudgetCategory) -> BudgetCategory:
        """Commit mutations to an existing BudgetCategory."""
        self._db.commit()
        self._db.refresh(category)
        return category

    def count_transactions_for_category(self, user_id: str, category_id: str) -> int:
        """Count how many transactions reference category_id for user_id."""
        stmt = select(func.count(Transaction.id)).where(
            Transaction.user_id == user_id, Transaction.category_id == category_id
        )
        return int(self._db.execute(stmt).scalar_one())

    def delete_category(self, category: BudgetCategory) -> None:
        """Hard-delete an unused BudgetCategory."""
        self._db.delete(category)
        self._db.commit()

    def create_transaction(
        self,
        *,
        user_id: str,
        category_id: str | None,
        receipt_id: str | None,
        tx_date: date,
        amount: Decimal,
        merchant: str,
        is_unsecured_debt: bool,
        notes: str,
        payment_method: str = "debit",
        payment_account_id: str | None = None,
        debt_id: str | None = None,
        transaction_kind: str = "expense",
    ) -> Transaction:
        """Insert a new Transaction ledger entry."""
        tx = Transaction(
            user_id=user_id,
            category_id=category_id,
            payment_account_id=payment_account_id,
            debt_id=debt_id,
            receipt_id=receipt_id,
            date=tx_date,
            amount=amount,
            merchant=merchant.strip(),
            payment_method=payment_method,
            transaction_kind=transaction_kind,
            is_unsecured_debt=is_unsecured_debt,
            notes=notes,
        )
        self._db.add(tx)
        self._db.commit()
        self._db.refresh(tx)
        return tx

    def get_transaction(self, user_id: str, transaction_id: str) -> Transaction | None:
        """Fetch a single transaction only if owned by user_id."""
        stmt = select(Transaction).where(
            Transaction.id == transaction_id, Transaction.user_id == user_id
        )
        return self._db.execute(stmt).scalar_one_or_none()

    def save_transaction(self, tx: Transaction) -> Transaction:
        """Commit mutations to an existing Transaction."""
        self._db.commit()
        self._db.refresh(tx)
        return tx

    def delete_transaction(self, tx: Transaction) -> None:
        """Hard-delete a Transaction ledger entry."""
        self._db.delete(tx)
        self._db.commit()

    def list_transactions(
        self,
        user_id: str,
        *,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> list[Transaction]:
        """List transactions scoped strictly to user_id with optional date bounds."""
        stmt = select(Transaction).where(Transaction.user_id == user_id)
        if start_date is not None:
            stmt = stmt.where(Transaction.date >= start_date)
        if end_date is not None:
            stmt = stmt.where(Transaction.date <= end_date)
        stmt = stmt.order_by(Transaction.date.desc(), Transaction.created_at.desc())
        return list(self._db.execute(stmt).scalars().all())

    def list_debt_transactions(
        self,
        user_id: str,
        *,
        debt_id: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> list[Transaction]:
        """List all debt-related transactions (payments, charges, interest) scoped strictly to user_id."""
        stmt = select(Transaction).where(Transaction.user_id == user_id)
        if debt_id is not None:
            stmt = stmt.where(
                or_(
                    Transaction.debt_id == debt_id,
                    Transaction.notes.like(f"debt_id:{debt_id}%"),
                    Transaction.notes.like(f"debt_interest:{debt_id}%"),
                )
            )
        else:
            stmt = stmt.where(
                or_(
                    Transaction.debt_id.is_not(None),
                    Transaction.transaction_kind.in_(("debt_payment", "debt_interest")),
                    Transaction.notes.like("debt_id:%"),
                    Transaction.notes.like("debt_interest:%"),
                )
            )
        if start_date is not None:
            stmt = stmt.where(Transaction.date >= start_date)
        if end_date is not None:
            stmt = stmt.where(Transaction.date <= end_date)
        stmt = stmt.order_by(Transaction.date.desc(), Transaction.created_at.desc())
        return list(self._db.execute(stmt).scalars().all())

    def find_duplicate_transactions(
        self,
        user_id: str,
        *,
        tx_date: date,
        amount: Decimal,
        merchant: str,
    ) -> list[Transaction]:
        """Find existing transactions for user_id matching exact date, amount, and case-insensitive merchant."""
        normalized_merchant = merchant.strip().lower()
        if not normalized_merchant:
            return []
        stmt = (
            select(Transaction)
            .where(
                Transaction.user_id == user_id,
                Transaction.date == tx_date,
                Transaction.amount == amount,
                func.lower(func.trim(Transaction.merchant)) == normalized_merchant,
            )
            .order_by(Transaction.created_at.desc())
        )
        return list(self._db.execute(stmt).scalars().all())

    def create_receipt(
        self,
        *,
        user_id: str,
        file_path: str,
        raw_ocr_json: dict[str, Any],
        extraction_status: str = "pending_confirmation",
    ) -> Receipt:
        """Persist an extracted receipt awaiting user confirmation."""
        rec = Receipt(
            user_id=user_id,
            file_path=file_path,
            raw_ocr_json=raw_ocr_json,
            extraction_status=extraction_status,
        )
        self._db.add(rec)
        self._db.commit()
        self._db.refresh(rec)
        return rec

    def get_receipt(self, user_id: str, receipt_id: str) -> Receipt | None:
        """Fetch a receipt only if owned by user_id."""
        stmt = select(Receipt).where(Receipt.id == receipt_id, Receipt.user_id == user_id)
        return self._db.execute(stmt).scalar_one_or_none()

    def mark_receipt_confirmed(self, receipt: Receipt) -> Receipt:
        """Mark a pending receipt as confirmed with a UTC timestamp."""
        receipt.extraction_status = "confirmed"
        receipt.confirmed_at = datetime.now(UTC)
        self._db.commit()
        self._db.refresh(receipt)
        return receipt
