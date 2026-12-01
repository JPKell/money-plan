"""
Purpose: Orchestrate solvency analysis, debt CRUD/payments, multi-debt rollover amortization, target-date solving, and PRG export.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_debt_service.py
Invariants: All financial outputs use Decimal; all operations enforce tenant isolation or explicit delegation.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.models import Debt
from app.repositories.account_repository import AccountRepository
from app.repositories.debt_repository import DebtRepository
from app.repositories.spending_plan_repository import SpendingPlanRepository
from app.schemas.pressure_relief import (
    AmortizationSchedule,
    AmortizationStep,
    DebtCreate,
    DebtInterestCreate,
    DebtInterestRead,
    DebtPaymentCreate,
    DebtPaymentRead,
    DebtPayoffMilestone,
    DebtRead,
    DebtUpdate,
    PrgExportResponse,
    RolloverStrategy,
    SolvencySummary,
    TargetDateRequest,
    TargetDateSolution,
    WhatIfDeltaRequest,
    WhatIfDeltaResult,
)
from app.schemas.spending_plan import TransactionRead
from app.services.account_service import DEBT_ACCOUNT_TYPES, AccountService
from app.services.income_service import IncomeService
from app.utils.amortization_math import (
    DebtInput,
    RolloverSimulationResult,
    simulate_portfolio_rollover,
    simulate_what_if_delta,
    solve_target_date_payment,
)
from app.utils.errors import AuthorizationError, NotFoundError, ValidationError
from app.utils.income_math import quantize_money


def _to_debt_input(debt: Debt) -> DebtInput:
    return DebtInput(
        debt_id=debt.id,
        creditor_name=debt.creditor_name,
        balance=quantize_money(debt.balance),
        apr=debt.apr,
        min_payment=quantize_money(debt.min_payment),
        planned_payment=quantize_money(debt.planned_payment),
    )


def _to_schedule_dto(
    sim: RolloverSimulationResult, strategy: RolloverStrategy, monthly_budget: Decimal
) -> AmortizationSchedule:
    return AmortizationSchedule(
        strategy=strategy,
        monthly_budget=quantize_money(monthly_budget),
        months_to_payoff=sim.months_to_payoff,
        debt_free_date=sim.debt_free_date,
        total_interest=sim.total_interest,
        total_paid=sim.total_paid,
        first_month_interest=sim.first_month_interest,
        debt_milestones=[
            DebtPayoffMilestone(
                debt_id=m.debt_id,
                creditor_name=m.creditor_name,
                months_to_payoff=m.months_to_payoff,
                payoff_date=m.payoff_date,
                total_interest=m.total_interest,
            )
            for m in sim.milestones
        ],
        schedule=[
            AmortizationStep(
                month_index=row.month_index,
                payment_date=row.payment_date,
                payment_applied=row.payment_applied,
                interest_accrued=row.interest_accrued,
                principal_paid=row.principal_paid,
                remaining_balance=row.remaining_balance,
            )
            for row in sim.schedule
        ],
    )


class DebtService:
    """Service layer for Pressure Relief solvency, debt management, amortization, target-date, and PRG exports."""

    def __init__(
        self,
        debt_repo: DebtRepository,
        income_service: IncomeService,
        plan_repo: SpendingPlanRepository,
    ) -> None:
        self._debts = debt_repo
        self._income = income_service
        self._plans = plan_repo

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's debt records.")

    def _sync_linked_account_from_debt(
        self,
        user_id: str,
        debt: Debt,
        *,
        sync_name: bool = False,
    ) -> None:
        """Propagate debt balance (and optionally creditor name) to its linked PaymentAccount."""
        if not debt.payment_account_id:
            return
        db = getattr(self._debts, "_db", None)
        if db is None:
            return
        acc_repo = AccountRepository(db)
        acc = acc_repo.get_account(user_id, debt.payment_account_id)
        if acc is None:
            return
        acc.current_balance = quantize_money(debt.balance)
        if sync_name:
            acc.name = debt.creditor_name
        acc_repo.save_account(acc)

    def _resolve_or_create_linked_account(
        self,
        user_id: str,
        creditor_name: str,
        debt_type: str,
        balance: Decimal,
        explicit_account_id: str | None,
    ) -> str | None:
        """Attach an existing matching payment account or create one for revolving debt accounts."""
        db = getattr(self._debts, "_db", None)
        if db is None:
            return explicit_account_id
        acc_repo = AccountRepository(db)
        if explicit_account_id is not None:
            acc = acc_repo.get_account(user_id, explicit_account_id)
            if acc is None:
                raise NotFoundError("Payment account not found.", code="PAYMENT_ACCOUNT_NOT_FOUND")
            acc.current_balance = quantize_money(balance)
            acc_repo.save_account(acc)
            return acc.id
        if debt_type not in DEBT_ACCOUNT_TYPES:
            return None
        linked_ids = set(self._debts.list_debt_account_links(user_id).keys())
        existing = acc_repo.find_unlinked_debt_account_by_name(user_id, creditor_name, linked_ids)
        if existing is not None:
            existing.current_balance = quantize_money(balance)
            acc_repo.save_account(existing)
            return existing.id
        created_acc = acc_repo.create_account(
            user_id=user_id,
            name=creditor_name,
            account_type=debt_type,
            institution="",
            last_four="",
            current_balance=quantize_money(balance),
            credit_limit=None,
            currency="CAD",
            notes="",
        )
        return created_acc.id

    def create_debt(
        self, actor_user_id: str, target_user_id: str, payload: DebtCreate
    ) -> DebtRead:
        """Create an unsecured debt record for target_user_id and reconcile with a linked payment account."""
        self._enforce_tenant(actor_user_id, target_user_id)
        quantized_balance = quantize_money(payload.balance)
        linked_account_id = self._resolve_or_create_linked_account(
            target_user_id,
            payload.creditor_name,
            payload.debt_type,
            quantized_balance,
            payload.payment_account_id,
        )
        debt = self._debts.create_debt(
            user_id=target_user_id,
            creditor_name=payload.creditor_name,
            debt_type=payload.debt_type,
            balance=quantized_balance,
            apr=payload.apr,
            min_payment=quantize_money(payload.min_payment),
            planned_payment=quantize_money(payload.planned_payment),
            target_payoff_date=payload.target_payoff_date,
            payment_account_id=linked_account_id,
        )
        return DebtRead.model_validate(debt)

    def update_debt(
        self, actor_user_id: str, target_user_id: str, debt_id: str, payload: DebtUpdate
    ) -> DebtRead:
        """Update fields of a tenant-owned debt record and keep any linked account in sync."""
        self._enforce_tenant(actor_user_id, target_user_id)
        debt = self._debts.get_debt(target_user_id, debt_id)
        if debt is None:
            raise NotFoundError("Debt record not found.", code="DEBT_NOT_FOUND")
        name_changed = (
            payload.creditor_name is not None and payload.creditor_name.strip() != debt.creditor_name
        )
        if payload.creditor_name is not None:
            debt.creditor_name = payload.creditor_name.strip()
        if payload.debt_type is not None:
            debt.debt_type = payload.debt_type
        if payload.balance is not None:
            debt.balance = quantize_money(payload.balance)
            if debt.balance <= Decimal("0.00") and payload.status is None:
                debt.status = "paid_off"
            elif debt.balance > Decimal("0.00") and debt.status == "paid_off" and payload.status is None:
                debt.status = "active"
        if payload.apr is not None:
            debt.apr = payload.apr
        if payload.min_payment is not None:
            debt.min_payment = quantize_money(payload.min_payment)
        if payload.planned_payment is not None:
            debt.planned_payment = quantize_money(payload.planned_payment)
        if payload.target_payoff_date is not None:
            debt.target_payoff_date = payload.target_payoff_date
        if payload.status is not None:
            debt.status = payload.status
        if "payment_account_id" in payload.model_fields_set:
            if payload.payment_account_id is not None:
                db = getattr(self._debts, "_db", None)
                if db is not None:
                    acc = AccountRepository(db).get_account(
                        target_user_id, payload.payment_account_id
                    )
                    if acc is None:
                        raise NotFoundError(
                            "Payment account not found.", code="PAYMENT_ACCOUNT_NOT_FOUND"
                        )
            debt.payment_account_id = payload.payment_account_id
        updated = self._debts.update_debt(debt)
        self._sync_linked_account_from_debt(target_user_id, updated, sync_name=name_changed)
        return DebtRead.model_validate(updated)

    def record_payment(
        self, actor_user_id: str, target_user_id: str, debt_id: str, payload: DebtPaymentCreate
    ) -> DebtPaymentRead:
        """Record a payment against a debt, reducing its balance, syncing its linked account, and logging a ledger transaction."""
        self._enforce_tenant(actor_user_id, target_user_id)
        debt = self._debts.get_debt(target_user_id, debt_id)
        if debt is None:
            raise NotFoundError("Debt record not found.", code="DEBT_NOT_FOUND")

        pay_date = payload.payment_date or date.today()
        amount = quantize_money(payload.amount)
        if (
            payload.payment_account_id is not None
            and payload.payment_account_id != debt.payment_account_id
        ):
            AccountService(AccountRepository(self._plans._db)).apply_expense_to_account(
                target_user_id, payload.payment_account_id, amount
            )
        previous_balance = quantize_money(debt.balance)
        new_balance = quantize_money(max(Decimal("0.00"), previous_balance - amount))
        debt.balance = new_balance
        if new_balance <= Decimal("0.00"):
            debt.status = "paid_off"
        updated = self._debts.update_debt(debt)
        self._sync_linked_account_from_debt(target_user_id, updated)

        # Link to a debt_payment category in the payment month's spending plan if one exists
        category_id: str | None = None
        month_year = pay_date.strftime("%Y-%m")
        plan = self._plans.get_plan_by_month(target_user_id, month_year)
        if plan is not None:
            cats = self._plans.list_categories(target_user_id, plan.id, include_archived=False)
            debt_cat = next((c for c in cats if c.type == "debt_payment"), None)
            if debt_cat is not None:
                category_id = debt_cat.id

        note_suffix = f" | {payload.notes.strip()}" if payload.notes.strip() else ""
        tx = self._plans.create_transaction(
            user_id=target_user_id,
            category_id=category_id,
            payment_account_id=payload.payment_account_id,
            debt_id=updated.id,
            transaction_kind="debt_payment",
            receipt_id=None,
            tx_date=pay_date,
            amount=amount,
            merchant=f"Debt Payment: {updated.creditor_name}",
            payment_method=payload.payment_method,
            is_unsecured_debt=False,
            notes=f"debt_id:{updated.id}{note_suffix}",
        )
        return DebtPaymentRead(
            debt=DebtRead.model_validate(updated),
            transaction_id=tx.id,
            amount_paid=amount,
            payment_date=pay_date,
            previous_balance=previous_balance,
            new_balance=new_balance,
        )

    def add_interest(
        self, actor_user_id: str, target_user_id: str, debt_id: str, payload: DebtInterestCreate
    ) -> DebtInterestRead:
        """Add an interest charge (explicit or auto-calculated monthly APR interest) to a debt and sync its linked account."""
        self._enforce_tenant(actor_user_id, target_user_id)
        debt = self._debts.get_debt(target_user_id, debt_id)
        if debt is None:
            raise NotFoundError("Debt record not found.", code="DEBT_NOT_FOUND")

        charge_date = payload.charge_date or date.today()
        previous_balance = quantize_money(debt.balance)
        if payload.amount is not None:
            interest_amount = quantize_money(payload.amount)
        else:
            monthly_rate = debt.apr / Decimal("100") / Decimal("12")
            interest_amount = quantize_money(previous_balance * monthly_rate)
            if interest_amount <= Decimal("0.00"):
                raise ValidationError(
                    "Auto-calculated monthly interest is $0.00; enter an explicit amount or non-zero APR.",
                    code="ZERO_INTEREST_CHARGE",
                )

        new_balance = quantize_money(previous_balance + interest_amount)
        debt.balance = new_balance
        if new_balance > Decimal("0.00"):
            debt.status = "active"
        updated = self._debts.update_debt(debt)
        self._sync_linked_account_from_debt(target_user_id, updated)

        note_suffix = f" | {payload.notes.strip()}" if payload.notes.strip() else ""
        tx = self._plans.create_transaction(
            user_id=target_user_id,
            category_id=None,
            payment_account_id=None,
            debt_id=updated.id,
            transaction_kind="debt_interest",
            receipt_id=None,
            tx_date=charge_date,
            amount=interest_amount,
            merchant=f"Debt Interest: {updated.creditor_name}",
            is_unsecured_debt=True,
            notes=f"debt_interest:{updated.id}{note_suffix}",
        )
        return DebtInterestRead(
            debt=DebtRead.model_validate(updated),
            transaction_id=tx.id,
            interest_added=interest_amount,
            charge_date=charge_date,
            previous_balance=previous_balance,
            new_balance=new_balance,
        )

    def list_debt_transactions(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        debt_id: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> list[TransactionRead]:
        """List all historical debt payments, debt-account charges, and interest charges for target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        rows = self._plans.list_debt_transactions(
            target_user_id, debt_id=debt_id, start_date=start_date, end_date=end_date
        )
        cat_ids = list({r.category_id for r in rows if r.category_id is not None})
        cat_names = self._plans.get_category_names_by_ids(target_user_id, cat_ids)
        return [
            TransactionRead.model_validate(r).model_copy(
                update={"category_name": cat_names.get(r.category_id) if r.category_id else None}
            )
            for r in rows
        ]

    def delete_debt(self, actor_user_id: str, target_user_id: str, debt_id: str) -> None:
        """Delete a tenant-owned debt record."""
        self._enforce_tenant(actor_user_id, target_user_id)
        debt = self._debts.get_debt(target_user_id, debt_id)
        if debt is None:
            raise NotFoundError("Debt record not found.", code="DEBT_NOT_FOUND")
        self._debts.delete_debt(debt)

    def list_debts(
        self, actor_user_id: str, target_user_id: str, *, include_closed: bool = False
    ) -> list[DebtRead]:
        """List debts owned by target_user_id (active only by default)."""
        self._enforce_tenant(actor_user_id, target_user_id)
        return [
            DebtRead.model_validate(d)
            for d in self._debts.list_debts(target_user_id, active_only=not include_closed)
        ]

    def compute_solvency(
        self,
        actor_user_id: str,
        target_user_id: str,
        month_year: str,
        *,
        income_override: Decimal | None = None,
        essentials_override: Decimal | None = None,
        allow_delegated_read: bool = False,
    ) -> SolvencySummary:
        """Evaluate net monthly margin and debt-to-income ratio."""
        if not allow_delegated_read:
            self._enforce_tenant(actor_user_id, target_user_id)
        cash_flow = self._income.get_monthly_cash_flow(
            actor_user_id, target_user_id, month_year, allow_delegated_read=allow_delegated_read
        )
        plan = self._plans.get_plan_by_month(target_user_id, month_year)
        if income_override is not None:
            monthly_income = quantize_money(income_override)
        elif plan is not None and plan.income_override_amount is not None:
            monthly_income = quantize_money(plan.income_override_amount)
        else:
            monthly_income = cash_flow.normalized_monthly_net_income

        if essentials_override is not None:
            fixed_essentials = quantize_money(essentials_override)
        elif plan is not None:
            cats = self._plans.list_categories(target_user_id, plan.id, include_archived=False)
            fixed_essentials = quantize_money(
                sum((c.planned_amount for c in cats if c.type == "fixed_essential"), Decimal("0.00"))
            )
        else:
            fixed_essentials = Decimal("0.00")

        active_debts = self._debts.list_debts(target_user_id, active_only=True)
        total_bal = quantize_money(sum((d.balance for d in active_debts), Decimal("0.00")))
        total_min = quantize_money(sum((d.min_payment for d in active_debts), Decimal("0.00")))
        total_planned = quantize_money(
            sum((d.planned_payment for d in active_debts), Decimal("0.00"))
        )
        net_margin = quantize_money(monthly_income - fixed_essentials)
        dti = (
            quantize_money((total_min / monthly_income) * Decimal("100"))
            if monthly_income > Decimal("0")
            else Decimal("0.00")
        )
        return SolvencySummary(
            month_year=month_year,
            monthly_net_income=monthly_income,
            fixed_essentials=fixed_essentials,
            total_debt_balance=total_bal,
            total_min_debt_payments=total_min,
            total_planned_debt_payments=total_planned,
            net_monthly_margin=net_margin,
            debt_to_income_ratio=dti,
        )

    def simulate_portfolio(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        strategy: RolloverStrategy = "avalanche",
        monthly_budget: Decimal | None = None,
        debt_id: str | None = None,
        start_date: date | None = None,
    ) -> AmortizationSchedule:
        """Run single-debt or multi-debt rollover payoff simulation."""
        self._enforce_tenant(actor_user_id, target_user_id)
        selected = self._select_debts(target_user_id, debt_id)
        budget = (
            quantize_money(monthly_budget)
            if monthly_budget is not None
            else quantize_money(sum((d.planned_payment for d in selected), Decimal("0.00")))
        )
        min_floor = quantize_money(sum((d.min_payment for d in selected), Decimal("0.00")))
        sim = simulate_portfolio_rollover(
            selected,
            budget,
            strategy=strategy,
            start_date=start_date,
            enforce_min_floor=(budget >= min_floor),
        )
        return _to_schedule_dto(sim, strategy, budget)

    def solve_target_date(
        self,
        actor_user_id: str,
        target_user_id: str,
        payload: TargetDateRequest,
        *,
        start_date: date | None = None,
    ) -> TargetDateSolution:
        """Solve required monthly payment for target_date and evaluate solvency feasibility."""
        self._enforce_tenant(actor_user_id, target_user_id)
        selected = self._select_debts(target_user_id, payload.debt_id)
        target_months, req_pmt, min_floor, sim = solve_target_date_payment(
            selected, payload.target_date, strategy=payload.strategy, start_date=start_date
        )
        margin: Decimal | None = None
        feasible: bool | None = None
        shortfall: Decimal | None = None
        if payload.month_year:
            solv = self.compute_solvency(actor_user_id, target_user_id, payload.month_year)
            margin = solv.net_monthly_margin
            feasible = req_pmt <= margin
            shortfall = quantize_money(max(Decimal("0.00"), req_pmt - margin))
        return TargetDateSolution(
            target_date=payload.target_date,
            target_months=target_months,
            required_monthly_payment=req_pmt,
            minimum_payment_floor=min_floor,
            projected_total_interest=sim.total_interest,
            solvency_margin=margin,
            is_feasible=feasible,
            shortfall_to_goal=shortfall,
        )

    def simulate_what_if(
        self,
        actor_user_id: str,
        target_user_id: str,
        payload: WhatIfDeltaRequest,
        *,
        start_date: date | None = None,
    ) -> WhatIfDeltaResult:
        """Compare baseline payoff schedule against +ΔPMT or +ΔP hypothetical adjustments."""
        self._enforce_tenant(actor_user_id, target_user_id)
        selected = self._select_debts(target_user_id, payload.debt_id)
        baseline_budget = quantize_money(sum((d.planned_payment for d in selected), Decimal("0.00")))
        base, adj = simulate_what_if_delta(
            selected,
            baseline_budget,
            delta_monthly_payment=payload.delta_monthly_payment,
            delta_new_charge=payload.delta_new_charge,
            target_charge_debt_id=payload.target_charge_debt_id,
            strategy=payload.strategy,
            start_date=start_date,
        )
        return WhatIfDeltaResult(
            baseline_months=base.months_to_payoff,
            adjusted_months=adj.months_to_payoff,
            months_delta=adj.months_to_payoff - base.months_to_payoff,
            baseline_total_interest=base.total_interest,
            adjusted_total_interest=adj.total_interest,
            lifetime_interest_delta=quantize_money(adj.total_interest - base.total_interest),
            first_month_interest_delta=quantize_money(
                adj.first_month_interest - base.first_month_interest
            ),
            baseline_debt_free_date=base.debt_free_date,
            adjusted_debt_free_date=adj.debt_free_date,
        )

    def export_prg_summary(
        self,
        actor_user_id: str,
        target_user_id: str,
        month_year: str,
        *,
        allow_delegated_read: bool = False,
    ) -> PrgExportResponse:
        """Generate a clean, read-only Markdown Pressure Relief Group (PRG) summary."""
        if not allow_delegated_read:
            self._enforce_tenant(actor_user_id, target_user_id)
        solvency = self.compute_solvency(
            actor_user_id, target_user_id, month_year, allow_delegated_read=allow_delegated_read
        )
        debts = self._debts.list_debts(target_user_id, active_only=True)
        lines = [
            f"# Pressure Relief Group (PRG) Summary — {month_year}",
            "",
            "## Solvency Overview",
            f"- **Monthly Net Income:** ${solvency.monthly_net_income:,.2f}",
            f"- **Fixed Essentials:** ${solvency.fixed_essentials:,.2f}",
            f"- **Net Monthly Margin:** ${solvency.net_monthly_margin:,.2f}",
            f"- **Total Unsecured Debt:** ${solvency.total_debt_balance:,.2f}",
            f"- **Minimum Debt Payments:** ${solvency.total_min_debt_payments:,.2f}",
            f"- **Planned Debt Payments:** ${solvency.total_planned_debt_payments:,.2f}",
            f"- **Debt-to-Income Ratio (Min Payments):** {solvency.debt_to_income_ratio}%",
            "",
            "## Unsecured Debt Portfolio",
        ]
        if not debts:
            lines.append("- No active unsecured debts recorded.")
        else:
            lines.append("| Creditor | Type | Balance | APR | Min Payment | Planned Payment |")
            lines.append("| :--- | :--- | ---: | ---: | ---: | ---: |")
            for d in debts:
                lines.append(
                    f"| {d.creditor_name} | {d.debt_type} | ${d.balance:,.2f} | {d.apr}% | ${d.min_payment:,.2f} | ${d.planned_payment:,.2f} |"
                )
            try:
                sim = simulate_portfolio_rollover(
                    [_to_debt_input(d) for d in debts],
                    solvency.total_planned_debt_payments,
                    strategy="avalanche",
                    enforce_min_floor=(
                        solvency.total_planned_debt_payments >= solvency.total_min_debt_payments
                    ),
                )
                lines.extend(
                    [
                        "",
                        "## Avalanche Rollover Projection",
                        f"- **Projected Debt-Free Date:** {sim.debt_free_date.isoformat()} ({sim.months_to_payoff} months)",
                        f"- **Projected Lifetime Interest:** ${sim.total_interest:,.2f}",
                    ]
                )
            except ValidationError as exc:
                lines.extend(["", f"> **Warning:** {exc.message}"])

        return PrgExportResponse(
            month_year=month_year, markdown="\n".join(lines) + "\n", solvency=solvency
        )

    def _select_debts(self, user_id: str, debt_id: str | None) -> list[DebtInput]:
        if debt_id is not None:
            debt = self._debts.get_debt(user_id, debt_id)
            if debt is None:
                raise NotFoundError("Debt record not found.", code="DEBT_NOT_FOUND")
            return [_to_debt_input(debt)]
        debts = self._debts.list_debts(user_id, active_only=True)
        if not debts:
            raise ValidationError("No active debts found.", code="NO_ACTIVE_DEBTS")
        return [_to_debt_input(d) for d in debts]


def export_prg_summary(
    service: DebtService, actor_user_id: str, target_user_id: str, month_year: str
) -> PrgExportResponse:
    """Module-level convenience wrapper matching plan symbol contract for PRG summary export."""
    return service.export_prg_summary(actor_user_id, target_user_id, month_year)
