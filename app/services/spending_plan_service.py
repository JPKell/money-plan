"""
Purpose: Orchestrate monthly spending plans, customizable categories, transactions, and AI receipts.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_spending_plan_service.py
Invariants: All queries enforce tenant isolation; unused categories delete, used categories soft-archive.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.models import SpendingPlan
from app.repositories.account_repository import AccountRepository
from app.repositories.ai_settings_repository import AISettingsRepository
from app.repositories.debt_repository import DebtRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.schemas.spending_plan import (
    BudgetCategoryCreate,
    BudgetCategoryRead,
    BudgetCategoryUpdate,
    CategoryDeleteResult,
    ReceiptConfirmRequest,
    ReceiptRead,
    ReceiptUploadRequest,
    SpendingPlanRead,
    SpendingPlanUpsert,
    TransactionCreate,
    TransactionRead,
    TransactionUpdate,
)
from app.services.account_service import DEBT_ACCOUNT_TYPES, AccountService
from app.services.ai_settings_service import AISettingsService
from app.services.category_seeder import seed_default_categories
from app.services.income_service import IncomeService
from app.services.receipt_adapter import ReceiptExtractorProtocol, build_receipt_adapter
from app.utils.errors import AuthorizationError, NotFoundError, ValidationError
from app.utils.income_math import quantize_money


class SpendingPlanService:
    """Service layer for spending plan baselines, preset categories, ledger, and receipts."""

    def __init__(
        self,
        repo: SpendingPlanRepository,
        income_service: IncomeService,
        receipt_adapter: ReceiptExtractorProtocol | None = None,
    ) -> None:
        self._repo = repo
        self._income = income_service
        self._explicit_receipt_adapter = receipt_adapter
        self._receipt_adapter = receipt_adapter or build_receipt_adapter()

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's spending plan.")

    def _hydrate_plan(self, user_id: str, plan: SpendingPlan) -> SpendingPlanRead:
        all_categories = self._repo.list_categories(user_id, plan.id, include_archived=True)
        categories = [c for c in all_categories if not c.is_archived]
        archived_categories = [c for c in all_categories if c.is_archived]
        totals = {
            "fixed_essential": Decimal("0.00"),
            "variable": Decimal("0.00"),
            "debt_payment": Decimal("0.00"),
            "savings": Decimal("0.00"),
        }
        for cat in categories:
            if cat.type in totals:
                totals[cat.type] += cat.planned_amount

        total_planned = quantize_money(sum(totals.values(), Decimal("0.00")))
        effective_income = quantize_money(
            plan.income_override_amount
            if plan.income_override_amount is not None
            else plan.computed_monthly_net_income
        )
        surplus = quantize_money(effective_income - total_planned)
        return SpendingPlanRead(
            id=plan.id,
            user_id=plan.user_id,
            month_year=plan.month_year,
            computed_monthly_net_income=quantize_money(plan.computed_monthly_net_income),
            income_override_amount=plan.income_override_amount,
            effective_monthly_income=effective_income,
            daily_limit=plan.daily_limit,
            weekly_limit=plan.weekly_limit,
            fixed_essentials_total=quantize_money(totals["fixed_essential"]),
            variable_total=quantize_money(totals["variable"]),
            debt_payment_total=quantize_money(totals["debt_payment"]),
            savings_total=quantize_money(totals["savings"]),
            total_planned_allocations=total_planned,
            unallocated_surplus=surplus,
            categories=[BudgetCategoryRead.model_validate(c) for c in categories],
            archived_categories=[BudgetCategoryRead.model_validate(c) for c in archived_categories],
        )

    def _carry_over_custom_categories(self, user_id: str, target_plan: SpendingPlan) -> None:
        """Carry forward per-user category active/inactive state and active custom categories from earlier months."""
        prior_all = self._repo.list_categories_before_month(user_id, target_plan.month_year)
        if not prior_all:
            return

        # Newest prior state per normalized category name for this user only
        latest_by_name: dict[str, object] = {}
        latest_cats = []
        for cat in prior_all:
            norm = cat.name.strip().lower()
            if not norm or norm in latest_by_name:
                continue
            latest_by_name[norm] = cat
            latest_cats.append(cat)

        existing_cats = self._repo.list_categories(user_id, target_plan.id, include_archived=True)
        existing_by_name = {c.name.strip().lower(): c.id for c in existing_cats}

        # Apply prior inactive status to newly seeded preset categories for this user only
        for existing_cat in existing_cats:
            prior_match = latest_by_name.get(existing_cat.name.strip().lower())
            if prior_match is not None and getattr(prior_match, "is_archived", False):
                existing_cat.is_archived = True
                self._repo.save_category(existing_cat)

        unique_to_copy = [
            cat
            for cat in latest_cats
            if not cat.is_system_template
            and not cat.is_archived
            and cat.name.strip().lower() not in existing_by_name
        ]
        if not unique_to_copy:
            return

        parent_ids = list({c.parent_category_id for c in unique_to_copy if c.parent_category_id})
        parent_names = self._repo.get_category_names_by_ids(user_id, parent_ids)

        ordered = [c for c in unique_to_copy if c.parent_category_id is None] + [
            c for c in unique_to_copy if c.parent_category_id is not None
        ]
        for cat in ordered:
            parent_id: str | None = None
            if cat.parent_category_id and cat.parent_category_id in parent_names:
                parent_id = existing_by_name.get(
                    parent_names[cat.parent_category_id].strip().lower()
                )
            created = self._repo.create_category(
                user_id=user_id,
                plan_id=target_plan.id,
                parent_category_id=parent_id,
                name=cat.name,
                cat_type=cat.type,
                planned_amount=Decimal("0.00"),
                sort_order=cat.sort_order,
                is_system_template=False,
            )
            existing_by_name[created.name.strip().lower()] = created.id

    def upsert_plan(
        self, actor_user_id: str, target_user_id: str, payload: SpendingPlanUpsert
    ) -> SpendingPlanRead:
        """Create (with preset + carried-over custom categories) or update a monthly spending plan."""
        self._enforce_tenant(actor_user_id, target_user_id)
        cash_flow = self._income.get_monthly_cash_flow(
            actor_user_id, target_user_id, payload.month_year
        )
        existing = self._repo.get_plan_by_month(target_user_id, payload.month_year)
        if existing is None:
            plan = self._repo.create_plan(
                user_id=target_user_id,
                month_year=payload.month_year,
                computed_monthly_net_income=cash_flow.normalized_monthly_net_income,
                income_override_amount=payload.income_override_amount,
                daily_limit=payload.daily_limit,
                weekly_limit=payload.weekly_limit,
            )
            if payload.seed_presets:
                seed_default_categories(self._repo, user_id=target_user_id, plan_id=plan.id)
                self._carry_over_custom_categories(target_user_id, plan)
        else:
            plan = self._repo.update_plan(
                existing,
                computed_monthly_net_income=cash_flow.normalized_monthly_net_income,
                income_override_amount=payload.income_override_amount,
                daily_limit=payload.daily_limit,
                weekly_limit=payload.weekly_limit,
            )
        return self._hydrate_plan(target_user_id, plan)

    def get_plan(
        self,
        actor_user_id: str,
        target_user_id: str,
        month_year: str,
        *,
        allow_delegated_read: bool = False,
    ) -> SpendingPlanRead:
        """Retrieve a monthly spending plan with live category totals and surplus."""
        if not allow_delegated_read:
            self._enforce_tenant(actor_user_id, target_user_id)
        plan = self._repo.get_plan_by_month(target_user_id, month_year)
        if plan is None:
            raise NotFoundError(
                f"No spending plan found for {month_year}.", code="SPENDING_PLAN_NOT_FOUND"
            )
        return self._hydrate_plan(target_user_id, plan)

    def add_category(
        self, actor_user_id: str, target_user_id: str, payload: BudgetCategoryCreate
    ) -> BudgetCategoryRead:
        """Add a custom category (optionally nested under parent_category_id) and carry it forward to existing future plans."""
        self._enforce_tenant(actor_user_id, target_user_id)
        plan = self._repo.get_plan_by_id(target_user_id, payload.plan_id)
        if plan is None:
            raise NotFoundError("Spending plan not found.", code="SPENDING_PLAN_NOT_FOUND")
        parent_name: str | None = None
        if payload.parent_category_id is not None:
            parent = self._repo.get_category(target_user_id, payload.parent_category_id)
            if parent is None or parent.plan_id != plan.id:
                raise ValidationError(
                    "parent_category_id must belong to the same spending plan.",
                    code="INVALID_PARENT_CATEGORY",
                )
            parent_name = parent.name.strip().lower()
        cat = self._repo.create_category(
            user_id=target_user_id,
            plan_id=plan.id,
            parent_category_id=payload.parent_category_id,
            name=payload.name,
            cat_type=payload.type,
            planned_amount=quantize_money(payload.planned_amount),
            sort_order=payload.sort_order,
            is_system_template=False,
        )
        normalized_new = cat.name.strip().lower()
        for future_plan in self._repo.list_plans_after(target_user_id, plan.month_year):
            future_cats = self._repo.list_categories(
                target_user_id, future_plan.id, include_archived=True
            )
            future_by_name = {c.name.strip().lower(): c.id for c in future_cats}
            if normalized_new in future_by_name:
                continue
            future_parent_id = future_by_name.get(parent_name) if parent_name else None
            self._repo.create_category(
                user_id=target_user_id,
                plan_id=future_plan.id,
                parent_category_id=future_parent_id,
                name=cat.name,
                cat_type=cat.type,
                planned_amount=Decimal("0.00"),
                sort_order=cat.sort_order,
                is_system_template=False,
            )
        return BudgetCategoryRead.model_validate(cat)

    def update_category(
        self,
        actor_user_id: str,
        target_user_id: str,
        category_id: str,
        payload: BudgetCategoryUpdate,
    ) -> BudgetCategoryRead:
        """Rename, retype, reallocate, reparent, reorder, or archive/restore a preset or custom category."""
        self._enforce_tenant(actor_user_id, target_user_id)
        cat = self._repo.get_category(target_user_id, category_id)
        if cat is None:
            raise NotFoundError("Budget category not found.", code="CATEGORY_NOT_FOUND")
        old_name_norm = cat.name.strip().lower()
        if payload.name is not None:
            cat.name = payload.name.strip()
        if payload.type is not None:
            cat.type = payload.type
        if payload.planned_amount is not None:
            cat.planned_amount = quantize_money(payload.planned_amount)
        if payload.sort_order is not None:
            cat.sort_order = payload.sort_order
        if payload.is_archived is not None:
            cat.is_archived = payload.is_archived
        if payload.parent_category_id is not None:
            if payload.parent_category_id == cat.id:
                raise ValidationError("Category cannot be its own parent.", code="CYCLIC_CATEGORY")
            parent = self._repo.get_category(target_user_id, payload.parent_category_id)
            if parent is None or parent.plan_id != cat.plan_id:
                raise ValidationError(
                    "parent_category_id must belong to the same spending plan.",
                    code="INVALID_PARENT_CATEGORY",
                )
            cat.parent_category_id = payload.parent_category_id
        saved = self._repo.save_category(cat)

        # Propagate active/inactive toggle forward to existing future plans for this user only
        if payload.is_archived is not None:
            source_plan = self._repo.get_plan_by_id(target_user_id, saved.plan_id)
            if source_plan is not None:
                for future_plan in self._repo.list_plans_after(
                    target_user_id, source_plan.month_year
                ):
                    future_cats = self._repo.list_categories(
                        target_user_id, future_plan.id, include_archived=True
                    )
                    matched = next(
                        (
                            c
                            for c in future_cats
                            if c.name.strip().lower()
                            in {old_name_norm, saved.name.strip().lower()}
                        ),
                        None,
                    )
                    if matched is not None:
                        matched.is_archived = payload.is_archived
                        self._repo.save_category(matched)
                    elif payload.is_archived is False and not saved.is_system_template:
                        self._repo.create_category(
                            user_id=target_user_id,
                            plan_id=future_plan.id,
                            name=saved.name,
                            cat_type=saved.type,
                            planned_amount=Decimal("0.00"),
                            sort_order=saved.sort_order,
                            is_system_template=False,
                        )
        return BudgetCategoryRead.model_validate(saved)

    def remove_category(
        self, actor_user_id: str, target_user_id: str, category_id: str
    ) -> CategoryDeleteResult:
        """Mark a category inactive (soft-archive) for target_user_id so historical transactions remain intact."""
        self._enforce_tenant(actor_user_id, target_user_id)
        cat = self._repo.get_category(target_user_id, category_id)
        if cat is None:
            raise NotFoundError("Budget category not found.", code="CATEGORY_NOT_FOUND")
        cat.is_archived = True
        self._repo.save_category(cat)

        # Keep this category inactive in any already-existing future months for this user only
        source_plan = self._repo.get_plan_by_id(target_user_id, cat.plan_id)
        if source_plan is not None:
            norm_name = cat.name.strip().lower()
            for future_plan in self._repo.list_plans_after(target_user_id, source_plan.month_year):
                future_cats = self._repo.list_categories(
                    target_user_id, future_plan.id, include_archived=False
                )
                for fc in future_cats:
                    if fc.name.strip().lower() == norm_name:
                        fc.is_archived = True
                        self._repo.save_category(fc)
        return CategoryDeleteResult(category_id=cat.id, action="archived")

    def _resolve_category_for_date(
        self,
        actor_user_id: str,
        target_user_id: str,
        category_id: str,
        tx_date: date,
    ) -> tuple[str, str]:
        """Ensure a transaction's category belongs to the spending plan matching tx_date's month."""
        cat = self._repo.get_category(target_user_id, category_id)
        if cat is None:
            raise NotFoundError("Budget category not found.", code="CATEGORY_NOT_FOUND")
        tx_month_year = tx_date.strftime("%Y-%m")
        source_plan = self._repo.get_plan_by_id(target_user_id, cat.plan_id)
        if source_plan is None or source_plan.month_year == tx_month_year:
            return cat.id, cat.name

        target_plan = self._repo.get_plan_by_month(target_user_id, tx_month_year)
        if target_plan is None:
            cash_flow = self._income.get_monthly_cash_flow(
                actor_user_id, target_user_id, tx_month_year
            )
            target_plan = self._repo.create_plan(
                user_id=target_user_id,
                month_year=tx_month_year,
                computed_monthly_net_income=cash_flow.normalized_monthly_net_income,
                income_override_amount=None,
                daily_limit=None,
                weekly_limit=None,
            )
            seed_default_categories(self._repo, user_id=target_user_id, plan_id=target_plan.id)
            self._carry_over_custom_categories(target_user_id, target_plan)

        target_cats = self._repo.list_categories(
            target_user_id, target_plan.id, include_archived=False
        )
        normalized_name = cat.name.strip().lower()
        matched = next((c for c in target_cats if c.name.strip().lower() == normalized_name), None)
        if matched is not None:
            return matched.id, matched.name

        created = self._repo.create_category(
            user_id=target_user_id,
            plan_id=target_plan.id,
            name=cat.name,
            cat_type=cat.type,
            planned_amount=Decimal("0.00"),
            sort_order=cat.sort_order,
            is_system_template=cat.is_system_template,
        )
        return created.id, created.name

    def _resolve_tx_debt_id(self, tx: object) -> str | None:
        """Resolve a transaction's debt_id from its explicit column or legacy notes prefix."""
        direct = getattr(tx, "debt_id", None)
        if direct:
            return str(direct)
        notes = str(getattr(tx, "notes", "") or "")
        for prefix in ("debt_id:", "debt_interest:"):
            if notes.startswith(prefix):
                return notes[len(prefix) :].split("|", 1)[0].strip() or None
        return None

    def _adjust_debt_balance(self, user_id: str, debt_id: str, delta: Decimal) -> None:
        """Adjust a debt balance by delta (positive adds to balance, negative reduces) and sync linked account."""
        db = getattr(self._repo, "_db", None)
        if db is None or delta == Decimal("0.00"):
            return
        debt_repo = DebtRepository(db)
        debt = debt_repo.get_debt(user_id, debt_id)
        if debt is None:
            return
        new_bal = quantize_money(max(Decimal("0.00"), quantize_money(debt.balance) + delta))
        debt.balance = new_bal
        if new_bal <= Decimal("0.00") and debt.status == "active":
            debt.status = "paid_off"
        elif new_bal > Decimal("0.00") and debt.status == "paid_off":
            debt.status = "active"
        debt_repo.update_debt(debt)
        if debt.payment_account_id:
            acc_repo = AccountRepository(db)
            acc = acc_repo.get_account(user_id, debt.payment_account_id)
            if acc is not None:
                acc.current_balance = new_bal
                acc_repo.save_account(acc)

    def create_transaction(
        self, actor_user_id: str, target_user_id: str, payload: TransactionCreate
    ) -> TransactionRead:
        """Record a transaction in the user's ledger, mapping its category and syncing linked accounts/debts."""
        self._enforce_tenant(actor_user_id, target_user_id)
        resolved_category_id: str | None = None
        resolved_category_name: str | None = None
        if payload.category_id is not None:
            resolved_category_id, resolved_category_name = self._resolve_category_for_date(
                actor_user_id, target_user_id, payload.category_id, payload.date
            )
        amount = quantize_money(payload.amount)
        linked_account = None
        resolved_debt_id: str | None = payload.debt_id
        if payload.payment_account_id is not None:
            linked_account = AccountService(
                AccountRepository(self._repo._db)
            ).apply_expense_to_account(target_user_id, payload.payment_account_id, amount)
            if linked_account.linked_debt_id is not None:
                resolved_debt_id = linked_account.linked_debt_id
        elif resolved_debt_id is not None:
            self._adjust_debt_balance(target_user_id, resolved_debt_id, amount)
        if payload.is_unsecured_debt is not None:
            is_unsecured_debt = payload.is_unsecured_debt
        else:
            is_unsecured_debt = (
                payload.payment_method == "credit_card"
                or resolved_debt_id is not None
                or (
                    linked_account is not None
                    and linked_account.account_type in DEBT_ACCOUNT_TYPES
                    and payload.payment_method != "prepaid_credit_card"
                )
            )
        tx = self._repo.create_transaction(
            user_id=target_user_id,
            category_id=resolved_category_id,
            payment_account_id=payload.payment_account_id,
            debt_id=resolved_debt_id,
            transaction_kind="expense",
            receipt_id=payload.receipt_id,
            tx_date=payload.date,
            amount=amount,
            merchant=payload.merchant,
            payment_method=payload.payment_method,
            is_unsecured_debt=is_unsecured_debt,
            notes=payload.notes,
        )
        return TransactionRead.model_validate(tx).model_copy(
            update={"category_name": resolved_category_name}
        )

    def update_transaction(
        self,
        actor_user_id: str,
        target_user_id: str,
        transaction_id: str,
        payload: TransactionUpdate,
    ) -> TransactionRead:
        """Edit an existing transaction, adjusting linked payment account and debt balances."""
        self._enforce_tenant(actor_user_id, target_user_id)
        tx = self._repo.get_transaction(target_user_id, transaction_id)
        if tx is None:
            raise NotFoundError("Transaction not found.", code="TRANSACTION_NOT_FOUND")

        fields_set = payload.model_fields_set
        old_amount = quantize_money(tx.amount)
        old_account_id = tx.payment_account_id
        tx_kind = tx.transaction_kind or (
            "debt_payment"
            if tx.notes.startswith("debt_id:")
            else "debt_interest"
            if tx.notes.startswith("debt_interest:")
            else "expense"
        )
        resolved_debt_id = self._resolve_tx_debt_id(tx)

        new_date = payload.date if payload.date is not None else tx.date
        new_amount = quantize_money(payload.amount) if payload.amount is not None else old_amount
        new_account_id = (
            payload.payment_account_id if "payment_account_id" in fields_set else old_account_id
        )

        # Reconcile payment account and debt balances when account or amount changes
        if new_account_id != old_account_id or new_amount != old_amount:
            account_svc = AccountService(AccountRepository(self._repo._db))
            if tx_kind == "debt_payment":
                if old_account_id is not None:
                    account_svc.reverse_expense_from_account(
                        target_user_id, old_account_id, old_amount
                    )
                if new_account_id is not None:
                    account_svc.apply_expense_to_account(
                        target_user_id, new_account_id, new_amount
                    )
                if resolved_debt_id is not None and new_amount != old_amount:
                    self._adjust_debt_balance(
                        target_user_id, resolved_debt_id, old_amount - new_amount
                    )
            elif tx_kind == "debt_interest":
                if resolved_debt_id is not None and new_amount != old_amount:
                    self._adjust_debt_balance(
                        target_user_id, resolved_debt_id, new_amount - old_amount
                    )
            else:
                if old_account_id is not None:
                    account_svc.reverse_expense_from_account(
                        target_user_id, old_account_id, old_amount
                    )
                elif resolved_debt_id is not None:
                    self._adjust_debt_balance(target_user_id, resolved_debt_id, -old_amount)
                if new_account_id is not None:
                    updated_acc = account_svc.apply_expense_to_account(
                        target_user_id, new_account_id, new_amount
                    )
                    resolved_debt_id = updated_acc.linked_debt_id
                else:
                    resolved_debt_id = None

        # Resolve category against the resulting transaction date's spending plan
        candidate_cat_id = (
            payload.category_id if "category_id" in fields_set else tx.category_id
        )

        resolved_category_id: str | None = None
        resolved_category_name: str | None = None
        if candidate_cat_id is not None:
            resolved_category_id, resolved_category_name = self._resolve_category_for_date(
                actor_user_id, target_user_id, candidate_cat_id, new_date
            )

        tx.category_id = resolved_category_id
        tx.payment_account_id = new_account_id
        tx.debt_id = resolved_debt_id
        tx.date = new_date
        tx.amount = new_amount
        if payload.merchant is not None:
            tx.merchant = payload.merchant.strip()
        if payload.payment_method is not None:
            tx.payment_method = payload.payment_method
        if payload.is_unsecured_debt is not None:
            tx.is_unsecured_debt = payload.is_unsecured_debt
        if payload.notes is not None:
            tx.notes = payload.notes

        saved = self._repo.save_transaction(tx)
        return TransactionRead.model_validate(saved).model_copy(
            update={"category_name": resolved_category_name}
        )

    def delete_transaction(
        self, actor_user_id: str, target_user_id: str, transaction_id: str
    ) -> None:
        """Completely delete a transaction and reverse its balance effect on any linked account and debt."""
        self._enforce_tenant(actor_user_id, target_user_id)
        tx = self._repo.get_transaction(target_user_id, transaction_id)
        if tx is None:
            raise NotFoundError("Transaction not found.", code="TRANSACTION_NOT_FOUND")
        amount = quantize_money(tx.amount)
        tx_kind = tx.transaction_kind or (
            "debt_payment"
            if tx.notes.startswith("debt_id:")
            else "debt_interest"
            if tx.notes.startswith("debt_interest:")
            else "expense"
        )
        resolved_debt_id = self._resolve_tx_debt_id(tx)
        if tx_kind == "debt_payment":
            if tx.payment_account_id is not None:
                AccountService(AccountRepository(self._repo._db)).reverse_expense_from_account(
                    target_user_id, tx.payment_account_id, amount
                )
            if resolved_debt_id is not None:
                self._adjust_debt_balance(target_user_id, resolved_debt_id, amount)
        elif tx_kind == "debt_interest":
            if resolved_debt_id is not None:
                self._adjust_debt_balance(target_user_id, resolved_debt_id, -amount)
        else:
            if tx.payment_account_id is not None:
                AccountService(AccountRepository(self._repo._db)).reverse_expense_from_account(
                    target_user_id, tx.payment_account_id, amount
                )
            elif resolved_debt_id is not None:
                self._adjust_debt_balance(target_user_id, resolved_debt_id, -amount)
        self._repo.delete_transaction(tx)

    def list_transactions(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> list[TransactionRead]:
        """List ledger transactions belonging strictly to target_user_id with resolved category names."""
        self._enforce_tenant(actor_user_id, target_user_id)
        rows = self._repo.list_transactions(
            target_user_id, start_date=start_date, end_date=end_date
        )
        cat_ids = list({r.category_id for r in rows if r.category_id is not None})
        cat_names = self._repo.get_category_names_by_ids(target_user_id, cat_ids)
        return [
            TransactionRead.model_validate(r).model_copy(
                update={"category_name": cat_names.get(r.category_id) if r.category_id else None}
            )
            for r in rows
        ]

    def find_duplicate_transactions(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        tx_date: date,
        amount: Decimal,
        merchant: str,
    ) -> list[TransactionRead]:
        """Return existing ledger transactions matching date, amount, and merchant for target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        normalized_merchant = merchant.strip()
        if not normalized_merchant:
            return []
        quantized_amount = amount.quantize(Decimal("0.01"))
        rows = self._repo.find_duplicate_transactions(
            target_user_id,
            tx_date=tx_date,
            amount=quantized_amount,
            merchant=normalized_merchant,
        )
        cat_ids = list({r.category_id for r in rows if r.category_id is not None})
        cat_names = self._repo.get_category_names_by_ids(target_user_id, cat_ids)
        return [
            TransactionRead.model_validate(r).model_copy(
                update={"category_name": cat_names.get(r.category_id) if r.category_id else None}
            )
            for r in rows
        ]

    def extract_receipt(
        self, actor_user_id: str, target_user_id: str, payload: ReceiptUploadRequest
    ) -> ReceiptRead:
        """Run AI receipt extraction using active categories and persist pending_confirmation."""
        self._enforce_tenant(actor_user_id, target_user_id)
        active_categories = self._repo.list_active_category_names(
            target_user_id, plan_id=payload.plan_id
        )
        adapter = (
            self._explicit_receipt_adapter
            if self._explicit_receipt_adapter is not None
            else AISettingsService(
                AISettingsRepository(self._repo._db)
            ).resolve_receipt_adapter(target_user_id)
        )
        extraction = adapter.extract(
            file_name=payload.file_name,
            content_base64=payload.content_base64,
            active_categories=active_categories,
            reference_date=payload.client_date or date.today(),
        )
        receipt = self._repo.create_receipt(
            user_id=target_user_id,
            file_path=f"uploads/{target_user_id}/{payload.file_name}",
            raw_ocr_json=extraction.model_dump(mode="json"),
            extraction_status="pending_confirmation",
        )
        return ReceiptRead.model_validate(receipt)

    def confirm_receipt(
        self,
        actor_user_id: str,
        target_user_id: str,
        receipt_id: str,
        payload: ReceiptConfirmRequest,
    ) -> TransactionRead:
        """Confirm a pending receipt and commit it as a ledger transaction."""
        self._enforce_tenant(actor_user_id, target_user_id)
        receipt = self._repo.get_receipt(target_user_id, receipt_id)
        if receipt is None:
            raise NotFoundError("Receipt not found.", code="RECEIPT_NOT_FOUND")
        if receipt.extraction_status == "confirmed":
            raise ValidationError("Receipt has already been confirmed.", code="RECEIPT_CONFIRMED")
        tx = self.create_transaction(
            actor_user_id,
            target_user_id,
            TransactionCreate(
                category_id=payload.category_id,
                payment_account_id=payload.payment_account_id,
                receipt_id=receipt.id,
                date=payload.date,
                amount=payload.amount,
                merchant=payload.merchant,
                payment_method=payload.payment_method,
                is_unsecured_debt=payload.is_unsecured_debt,
                notes=payload.notes,
            ),
        )
        self._repo.mark_receipt_confirmed(receipt)
        return tx
