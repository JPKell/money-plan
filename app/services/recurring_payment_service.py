"""
Purpose: Orchestrate tenant-scoped recurring monthly payment CRUD and 1-click log-paid ledger integration.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_recurring_payment_service.py
Invariants: All amounts use Decimal; due_day clamps cleanly to target month length; strict tenant isolation.
"""

from __future__ import annotations

import calendar
from datetime import date
from decimal import Decimal

from app.repositories.account_repository import AccountRepository
from app.repositories.recurring_payment_repository import RecurringPaymentRepository
from app.schemas.recurring_payment import (
    RecurringPaymentCreate,
    RecurringPaymentLogRequest,
    RecurringPaymentRead,
    RecurringPaymentUpdate,
)
from app.schemas.spending_plan import (
    BudgetCategoryCreate,
    SpendingPlanUpsert,
    TransactionCreate,
    TransactionRead,
)
from app.services.spending_plan_service import SpendingPlanService
from app.utils.errors import AuthorizationError, NotFoundError, ValidationError
from app.utils.income_math import quantize_money


def _clamped_due_date(month_year: str, due_day: int) -> date:
    try:
        year_s, month_s = month_year.split("-")
        year, month = int(year_s), int(month_s)
        last_day = calendar.monthrange(year, month)[1]
        return date(year, month, min(due_day, last_day))
    except (ValueError, calendar.IllegalMonthError) as exc:
        raise ValidationError(
            "month_year must be formatted as YYYY-MM.", code="INVALID_MONTH_YEAR"
        ) from exc


class RecurringPaymentService:
    """Service layer managing recurring monthly bills and posting them to the transaction ledger."""

    def __init__(
        self,
        repo: RecurringPaymentRepository,
        plan_service: SpendingPlanService,
        account_repo: AccountRepository,
    ) -> None:
        self._repo = repo
        self._plans = plan_service
        self._accounts = account_repo

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's recurring payments.")

    def _verify_account(self, user_id: str, payment_account_id: str | None) -> None:
        if (
            payment_account_id is not None
            and self._accounts.get_account(user_id, payment_account_id) is None
        ):
            raise NotFoundError(
                "Payment account not found.", code="PAYMENT_ACCOUNT_NOT_FOUND"
            )

    def create_payment(
        self, actor_user_id: str, target_user_id: str, payload: RecurringPaymentCreate
    ) -> RecurringPaymentRead:
        """Create a recurring monthly payment scoped to target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        self._verify_account(target_user_id, payload.payment_account_id)
        rec = self._repo.create_payment(
            user_id=target_user_id,
            name=payload.name,
            amount=quantize_money(payload.amount),
            due_day=payload.due_day,
            category_name=payload.category_name,
            payment_method=payload.payment_method,
            payment_account_id=payload.payment_account_id,
            autopay=payload.autopay,
            is_active=payload.is_active,
            notes=payload.notes,
        )
        return RecurringPaymentRead.model_validate(rec)

    def list_payments(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        include_inactive: bool = True,
    ) -> list[RecurringPaymentRead]:
        """List recurring payments owned by target_user_id ordered by due_day."""
        self._enforce_tenant(actor_user_id, target_user_id)
        return [
            RecurringPaymentRead.model_validate(r)
            for r in self._repo.list_payments(target_user_id, include_inactive=include_inactive)
        ]

    def update_payment(
        self,
        actor_user_id: str,
        target_user_id: str,
        payment_id: str,
        payload: RecurringPaymentUpdate,
    ) -> RecurringPaymentRead:
        """Update fields of a tenant-owned recurring monthly payment."""
        self._enforce_tenant(actor_user_id, target_user_id)
        rec = self._repo.get_payment(target_user_id, payment_id)
        if rec is None:
            raise NotFoundError("Recurring payment not found.", code="RECURRING_PAYMENT_NOT_FOUND")
        fields_set = payload.model_fields_set
        if payload.name is not None:
            rec.name = payload.name.strip()
        if payload.amount is not None:
            rec.amount = quantize_money(payload.amount)
        if payload.due_day is not None:
            rec.due_day = payload.due_day
        if payload.category_name is not None:
            rec.category_name = payload.category_name.strip()
        if payload.payment_method is not None:
            rec.payment_method = payload.payment_method
        if "payment_account_id" in fields_set:
            self._verify_account(target_user_id, payload.payment_account_id)
            rec.payment_account_id = payload.payment_account_id
        if payload.autopay is not None:
            rec.autopay = payload.autopay
        if payload.is_active is not None:
            rec.is_active = payload.is_active
        if payload.notes is not None:
            rec.notes = payload.notes.strip()
        return RecurringPaymentRead.model_validate(self._repo.save_payment(rec))

    def delete_payment(self, actor_user_id: str, target_user_id: str, payment_id: str) -> None:
        """Completely delete a recurring payment template (past logged transactions remain intact)."""
        self._enforce_tenant(actor_user_id, target_user_id)
        rec = self._repo.get_payment(target_user_id, payment_id)
        if rec is None:
            raise NotFoundError("Recurring payment not found.", code="RECURRING_PAYMENT_NOT_FOUND")
        self._repo.delete_payment(rec)

    def log_paid(
        self,
        actor_user_id: str,
        target_user_id: str,
        payment_id: str,
        payload: RecurringPaymentLogRequest,
    ) -> TransactionRead:
        """Record a recurring monthly payment as an expense transaction for the target month."""
        self._enforce_tenant(actor_user_id, target_user_id)
        rec = self._repo.get_payment(target_user_id, payment_id)
        if rec is None:
            raise NotFoundError("Recurring payment not found.", code="RECURRING_PAYMENT_NOT_FOUND")

        paid_date = payload.paid_date or _clamped_due_date(payload.month_year, rec.due_day)
        tx_month = paid_date.strftime("%Y-%m")
        amount = quantize_money(payload.amount if payload.amount is not None else rec.amount)

        category_id: str | None = None
        if rec.category_name.strip():
            plan = self._plans.upsert_plan(
                actor_user_id, target_user_id, SpendingPlanUpsert(month_year=tx_month)
            )
            norm = rec.category_name.strip().lower()
            matched = next(
                (c for c in plan.categories if c.name.strip().lower() == norm),
                None,
            )
            if matched is not None:
                category_id = matched.id
            else:
                created_cat = self._plans.add_category(
                    actor_user_id,
                    target_user_id,
                    BudgetCategoryCreate(
                        plan_id=plan.id,
                        name=rec.category_name.strip(),
                        type="fixed_essential",
                        planned_amount=Decimal("0.00"),
                    ),
                )
                category_id = created_cat.id

        extra_note = (payload.notes if payload.notes is not None else rec.notes).strip()
        note_text = f"recurring_id:{rec.id}" + (f" | {extra_note}" if extra_note else "")

        return self._plans.create_transaction(
            actor_user_id,
            target_user_id,
            TransactionCreate(
                category_id=category_id,
                payment_account_id=rec.payment_account_id,
                date=paid_date,
                amount=amount,
                merchant=rec.name,
                payment_method=rec.payment_method,  # type: ignore[arg-type]
                is_unsecured_debt=None,
                notes=note_text,
            ),
        )
