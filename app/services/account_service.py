"""
Purpose: Orchestrate tenant-scoped CRUD and balance adjustments for user payment accounts and cards with debt reconciliation.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_account_service.py
Invariants: All operations enforce actor_user_id == target_user_id and Decimal monetary precision; credit cards and lines of credit stay synced with linked debts.
"""

from __future__ import annotations

from decimal import Decimal

from app.models import PaymentAccount
from app.repositories.account_repository import AccountRepository
from app.repositories.debt_repository import DebtRepository
from app.schemas.account import PaymentAccountCreate, PaymentAccountRead, PaymentAccountUpdate
from app.utils.errors import AuthorizationError, NotFoundError
from app.utils.income_math import quantize_money

DEBT_ACCOUNT_TYPES = frozenset({"credit_card", "line_of_credit"})


class AccountService:
    """Service layer managing checking, savings, debit/credit cards, lines of credit, and cash wallets."""

    def __init__(self, repo: AccountRepository) -> None:
        self._repo = repo

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's payment accounts.")

    def _debt_repo(self) -> DebtRepository | None:
        db = getattr(self._repo, "_db", None)
        return DebtRepository(db) if db is not None else None

    def _ensure_linked_debt(self, user_id: str, account: PaymentAccount) -> str | None:
        """Ensure credit_card / line_of_credit accounts are reconciled with a matching Debt record."""
        if account.account_type not in DEBT_ACCOUNT_TYPES:
            return None
        debt_repo = self._debt_repo()
        if debt_repo is None:
            return None
        existing = debt_repo.get_debt_by_account_id(user_id, account.id)
        if existing is not None:
            return existing.id
        by_name = debt_repo.find_unlinked_debt_by_name(user_id, account.name)
        if by_name is not None:
            by_name.payment_account_id = account.id
            debt_repo.update_debt(by_name)
            account.current_balance = quantize_money(by_name.balance)
            self._repo.save_account(account)
            return by_name.id
        created = debt_repo.create_debt(
            user_id=user_id,
            creditor_name=account.name,
            debt_type=account.account_type,
            balance=quantize_money(max(Decimal("0.00"), account.current_balance)),
            apr=Decimal("0.00"),
            min_payment=Decimal("0.00"),
            planned_payment=Decimal("0.00"),
            target_payoff_date=None,
            payment_account_id=account.id,
        )
        return created.id

    def _sync_linked_debt_from_account(
        self,
        user_id: str,
        account: PaymentAccount,
        *,
        sync_name: bool = False,
    ) -> str | None:
        """Propagate balance (and optionally name/type) from a PaymentAccount to its linked Debt."""
        debt_repo = self._debt_repo()
        if debt_repo is None:
            return None
        debt = debt_repo.get_debt_by_account_id(user_id, account.id)
        if debt is None:
            if account.account_type in DEBT_ACCOUNT_TYPES:
                return self._ensure_linked_debt(user_id, account)
            return None
        new_bal = quantize_money(max(Decimal("0.00"), account.current_balance))
        debt.balance = new_bal
        if new_bal <= Decimal("0.00") and debt.status == "active":
            debt.status = "paid_off"
        elif new_bal > Decimal("0.00") and debt.status == "paid_off":
            debt.status = "active"
        if sync_name:
            debt.creditor_name = account.name
        debt_repo.update_debt(debt)
        return debt.id

    def create_account(
        self, actor_user_id: str, target_user_id: str, payload: PaymentAccountCreate
    ) -> PaymentAccountRead:
        """Create a new payment account or card for target_user_id, linking credit/LOC accounts to Debts."""
        self._enforce_tenant(actor_user_id, target_user_id)
        acc = self._repo.create_account(
            user_id=target_user_id,
            name=payload.name,
            account_type=payload.account_type,
            institution=payload.institution,
            last_four=payload.last_four,
            current_balance=quantize_money(payload.current_balance),
            credit_limit=(
                quantize_money(payload.credit_limit) if payload.credit_limit is not None else None
            ),
            currency=payload.currency,
            notes=payload.notes,
        )
        linked_debt_id = self._ensure_linked_debt(target_user_id, acc)
        return PaymentAccountRead.model_validate(acc).model_copy(
            update={"linked_debt_id": linked_debt_id}
        )

    def list_accounts(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        include_inactive: bool = False,
    ) -> list[PaymentAccountRead]:
        """List all payment accounts owned by target_user_id with linked debt metadata."""
        self._enforce_tenant(actor_user_id, target_user_id)
        debt_repo = self._debt_repo()
        links = debt_repo.list_debt_account_links(target_user_id) if debt_repo is not None else {}
        return [
            PaymentAccountRead.model_validate(a).model_copy(
                update={"linked_debt_id": links.get(a.id)}
            )
            for a in self._repo.list_accounts(target_user_id, include_inactive=include_inactive)
        ]

    def update_account(
        self,
        actor_user_id: str,
        target_user_id: str,
        account_id: str,
        payload: PaymentAccountUpdate,
    ) -> PaymentAccountRead:
        """Update properties or balance of a tenant-owned payment account and sync linked debt."""
        self._enforce_tenant(actor_user_id, target_user_id)
        acc = self._repo.get_account(target_user_id, account_id)
        if acc is None:
            raise NotFoundError("Payment account not found.", code="PAYMENT_ACCOUNT_NOT_FOUND")
        name_changed = payload.name is not None and payload.name.strip() != acc.name
        if payload.name is not None:
            acc.name = payload.name.strip()
        if payload.account_type is not None:
            acc.account_type = payload.account_type
        if payload.institution is not None:
            acc.institution = payload.institution.strip()
        if payload.last_four is not None:
            acc.last_four = payload.last_four.strip()[:4]
        if payload.current_balance is not None:
            acc.current_balance = quantize_money(payload.current_balance)
        if payload.credit_limit is not None:
            acc.credit_limit = quantize_money(payload.credit_limit)
        if payload.currency is not None:
            acc.currency = payload.currency.upper()
        if payload.is_active is not None:
            acc.is_active = payload.is_active
        if payload.notes is not None:
            acc.notes = payload.notes.strip()
        saved = self._repo.save_account(acc)
        linked_debt_id = self._sync_linked_debt_from_account(
            target_user_id, saved, sync_name=name_changed
        )
        return PaymentAccountRead.model_validate(saved).model_copy(
            update={"linked_debt_id": linked_debt_id}
        )

    def delete_account(self, actor_user_id: str, target_user_id: str, account_id: str) -> None:
        """Delete a tenant-owned payment account."""
        self._enforce_tenant(actor_user_id, target_user_id)
        acc = self._repo.get_account(target_user_id, account_id)
        if acc is None:
            raise NotFoundError("Payment account not found.", code="PAYMENT_ACCOUNT_NOT_FOUND")
        self._repo.delete_account(acc)

    def apply_expense_to_account(
        self, user_id: str, account_id: str, amount: Decimal
    ) -> PaymentAccountRead:
        """Apply an expense to an account (credit/LOC increases balance owed; bank/cash decreases) and sync linked debt."""
        acc = self._repo.get_account(user_id, account_id)
        if acc is None:
            raise NotFoundError("Payment account not found.", code="PAYMENT_ACCOUNT_NOT_FOUND")
        delta = quantize_money(amount)
        if acc.account_type in DEBT_ACCOUNT_TYPES:
            acc.current_balance = quantize_money(acc.current_balance + delta)
        else:
            acc.current_balance = quantize_money(acc.current_balance - delta)
        saved = self._repo.save_account(acc)
        linked_debt_id = self._sync_linked_debt_from_account(user_id, saved)
        return PaymentAccountRead.model_validate(saved).model_copy(
            update={"linked_debt_id": linked_debt_id}
        )

    def reverse_expense_from_account(
        self, user_id: str, account_id: str, amount: Decimal
    ) -> PaymentAccountRead | None:
        """Reverse a previously applied expense on a payment account and sync linked debt."""
        acc = self._repo.get_account(user_id, account_id)
        if acc is None:
            return None
        delta = quantize_money(amount)
        if acc.account_type in DEBT_ACCOUNT_TYPES:
            acc.current_balance = quantize_money(max(Decimal("0.00"), acc.current_balance - delta))
        else:
            acc.current_balance = quantize_money(acc.current_balance + delta)
        saved = self._repo.save_account(acc)
        linked_debt_id = self._sync_linked_debt_from_account(user_id, saved)
        return PaymentAccountRead.model_validate(saved).model_copy(
            update={"linked_debt_id": linked_debt_id}
        )

    def apply_income_to_account(
        self, user_id: str, account_id: str, amount: Decimal
    ) -> PaymentAccountRead:
        """Apply an income deposit to an account (bank/cash increases; credit/LOC reduces balance owed) and sync linked debt."""
        acc = self._repo.get_account(user_id, account_id)
        if acc is None:
            raise NotFoundError("Payment account not found.", code="PAYMENT_ACCOUNT_NOT_FOUND")
        delta = quantize_money(amount)
        if acc.account_type in DEBT_ACCOUNT_TYPES:
            acc.current_balance = quantize_money(max(Decimal("0.00"), acc.current_balance - delta))
        else:
            acc.current_balance = quantize_money(acc.current_balance + delta)
        saved = self._repo.save_account(acc)
        linked_debt_id = self._sync_linked_debt_from_account(user_id, saved)
        return PaymentAccountRead.model_validate(saved).model_copy(
            update={"linked_debt_id": linked_debt_id}
        )

    def reverse_income_from_account(
        self, user_id: str, account_id: str, amount: Decimal
    ) -> PaymentAccountRead | None:
        """Reverse a previously applied income deposit on a payment account and sync linked debt."""
        acc = self._repo.get_account(user_id, account_id)
        if acc is None:
            return None
        delta = quantize_money(amount)
        if acc.account_type in DEBT_ACCOUNT_TYPES:
            acc.current_balance = quantize_money(acc.current_balance + delta)
        else:
            acc.current_balance = quantize_money(acc.current_balance - delta)
        saved = self._repo.save_account(acc)
        linked_debt_id = self._sync_linked_debt_from_account(user_id, saved)
        return PaymentAccountRead.model_validate(saved).model_copy(
            update={"linked_debt_id": linked_debt_id}
        )
