"""
Purpose: Orchestrate flexible income streams, paychecks, gig rollups, shortfall forecasts, and cash flow.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_income_service.py
Invariants: All operations enforce actor_user_id == target_user_id unless explicitly authorized; Decimal only.
"""

from __future__ import annotations

import calendar
from datetime import date, timedelta
from decimal import Decimal

from app.models import IncomeSource
from app.repositories.account_repository import AccountRepository
from app.repositories.income_repository import IncomeRepository
from app.schemas.income import (
    GigJobCreate,
    GigJobRead,
    GigJobUpdate,
    IncomeSourceCreate,
    IncomeSourceRead,
    IncomeSourceUpdate,
    IncomeStreamSummary,
    MonthlyCashFlowSummary,
    PaycheckCreate,
    PaycheckRead,
    PaycheckUpdate,
    ShortfallForecastRequest,
    ShortfallForecastResponse,
)
from app.services.account_service import AccountService
from app.utils.errors import AuthorizationError, NotFoundError, ValidationError
from app.utils.income_math import (
    WEEKS_PER_MONTH,
    compute_effective_hourly_rate,
    forecast_schedule_shortfall,
    normalize_biweekly_net,
    normalize_currency_amount,
    normalize_weekly_net,
    quantize_money,
)


def _month_bounds(month_year: str) -> tuple[date, date]:
    try:
        year_s, month_s = month_year.split("-")
        year, month = int(year_s), int(month_s)
        last_day = calendar.monthrange(year, month)[1]
        return date(year, month, 1), date(year, month, last_day)
    except (ValueError, calendar.IllegalMonthError) as exc:
        raise ValidationError(
            "month_year must be formatted as YYYY-MM.", code="INVALID_MONTH_YEAR"
        ) from exc


class IncomeService:
    """Service layer for flexible income normalization, hourly extrapolation, and cash flow."""

    def __init__(self, repo: IncomeRepository) -> None:
        self._repo = repo

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's income records.")

    def _account_service(self) -> AccountService | None:
        db = getattr(self._repo, "_db", None)
        return AccountService(AccountRepository(db)) if db is not None else None

    def _verify_account(self, user_id: str, payment_account_id: str | None) -> None:
        if payment_account_id is None:
            return
        db = getattr(self._repo, "_db", None)
        if db is None:
            return
        if AccountRepository(db).get_account(user_id, payment_account_id) is None:
            raise NotFoundError("Payment account not found.", code="PAYMENT_ACCOUNT_NOT_FOUND")

    def create_source(
        self, actor_user_id: str, target_user_id: str, payload: IncomeSourceCreate
    ) -> IncomeSourceRead:
        """Create a new configured income stream for target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        if payload.pay_structure == "fixed_monthly" and payload.fixed_monthly_amount is None:
            raise ValidationError(
                "fixed_monthly_amount is required for fixed_monthly income sources.",
                code="MISSING_FIXED_AMOUNT",
            )
        self._verify_account(target_user_id, payload.payment_account_id)
        src = self._repo.create_source(
            user_id=target_user_id,
            name=payload.name,
            pay_structure=payload.pay_structure,
            fixed_monthly_amount=payload.fixed_monthly_amount,
            target_weekly_hours=payload.target_weekly_hours,
            lookback_days=payload.lookback_days,
            projection_mode=payload.projection_mode,
            payment_account_id=payload.payment_account_id,
            is_active=payload.is_active,
        )
        return IncomeSourceRead.model_validate(src)

    def list_sources(self, actor_user_id: str, target_user_id: str) -> list[IncomeSourceRead]:
        """Return all income sources owned by target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        return [IncomeSourceRead.model_validate(s) for s in self._repo.list_sources(target_user_id)]

    def update_source(
        self,
        actor_user_id: str,
        target_user_id: str,
        source_id: str,
        payload: IncomeSourceUpdate,
    ) -> IncomeSourceRead:
        """Update configuration fields of a tenant-owned income source."""
        self._enforce_tenant(actor_user_id, target_user_id)
        src = self._repo.get_source(target_user_id, source_id)
        if src is None:
            raise NotFoundError("Income source not found.", code="INCOME_SOURCE_NOT_FOUND")
        fields_set = payload.model_fields_set
        if "payment_account_id" in fields_set:
            self._verify_account(target_user_id, payload.payment_account_id)
            src.payment_account_id = payload.payment_account_id
        if payload.name is not None:
            src.name = payload.name.strip()
        if payload.pay_structure is not None:
            src.pay_structure = payload.pay_structure
        if "fixed_monthly_amount" in fields_set:
            src.fixed_monthly_amount = (
                quantize_money(payload.fixed_monthly_amount)
                if payload.fixed_monthly_amount is not None
                else None
            )
        if "target_weekly_hours" in fields_set:
            src.target_weekly_hours = payload.target_weekly_hours
        if payload.lookback_days is not None:
            src.lookback_days = payload.lookback_days
        if payload.projection_mode is not None:
            src.projection_mode = payload.projection_mode
        if payload.is_active is not None:
            src.is_active = payload.is_active
        return IncomeSourceRead.model_validate(self._repo.save_source(src))

    def delete_source(self, actor_user_id: str, target_user_id: str, source_id: str) -> None:
        """Delete a tenant-owned income source, reversing any linked account deposits on cascade-deleted entries."""
        self._enforce_tenant(actor_user_id, target_user_id)
        src = self._repo.get_source(target_user_id, source_id)
        if src is None:
            raise NotFoundError("Income source not found.", code="INCOME_SOURCE_NOT_FOUND")
        account_svc = self._account_service()
        if account_svc is not None:
            for pc in self._repo.list_paychecks(target_user_id, income_source_id=src.id):
                if pc.payment_account_id is not None:
                    account_svc.reverse_income_from_account(
                        target_user_id, pc.payment_account_id, quantize_money(pc.net_amount)
                    )
            for job in self._repo.list_gig_jobs(target_user_id, income_source_id=src.id):
                if job.payment_account_id is not None:
                    account_svc.reverse_income_from_account(
                        target_user_id,
                        job.payment_account_id,
                        quantize_money(job.base_currency_amount),
                    )
        self._repo.delete_source(src)

    def _resolve_or_create_default_source(
        self,
        user_id: str,
        income_source_id: str | None,
        *,
        preferred_structure: str,
        default_name: str,
        default_projection: str,
    ) -> IncomeSource:
        if income_source_id:
            src = self._repo.get_source(user_id, income_source_id)
            if src is None:
                raise NotFoundError("Income source not found.", code="INCOME_SOURCE_NOT_FOUND")
            return src
        sources = self._repo.list_sources(user_id, active_only=True)
        for existing in sources:
            if existing.pay_structure == preferred_structure:
                return existing
        if sources and preferred_structure != "gig_bit_work":
            return sources[0]
        return self._repo.create_source(
            user_id=user_id,
            name=default_name,
            pay_structure=preferred_structure,
            fixed_monthly_amount=None,
            target_weekly_hours=None,
            lookback_days=90,
            projection_mode=default_projection,
            is_active=True,
        )

    def record_paycheck(
        self, actor_user_id: str, target_user_id: str, payload: PaycheckCreate
    ) -> PaycheckRead:
        """Record a historical paycheck for a tenant-owned income source and deposit into target account if set."""
        self._enforce_tenant(actor_user_id, target_user_id)
        src = self._resolve_or_create_default_source(
            target_user_id,
            payload.income_source_id,
            preferred_structure="biweekly_variable",
            default_name="Primary Paychecks",
            default_projection="rolling_average",
        )
        resolved_account_id = (
            payload.payment_account_id
            if "payment_account_id" in payload.model_fields_set
            else src.payment_account_id
        )
        net_amount = quantize_money(payload.net_amount)
        if resolved_account_id is not None:
            account_svc = self._account_service()
            if account_svc is not None:
                account_svc.apply_income_to_account(
                    target_user_id, resolved_account_id, net_amount
                )
        rec = self._repo.create_paycheck(
            user_id=target_user_id,
            income_source_id=src.id,
            payment_account_id=resolved_account_id,
            pay_date=payload.pay_date or date.today(),
            net_amount=net_amount,
            gross_amount=(
                quantize_money(payload.gross_amount) if payload.gross_amount is not None else None
            ),
            hours_worked=payload.hours_worked,
        )
        return PaycheckRead.model_validate(rec)

    def list_paychecks(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        month_year: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> list[PaycheckRead]:
        """List paycheck entries for target_user_id, optionally filtered by YYYY-MM or date range."""
        self._enforce_tenant(actor_user_id, target_user_id)
        if start_date is not None or end_date is not None:
            since_d, until_d = start_date, end_date
        else:
            since_d, until_d = _month_bounds(month_year) if month_year else (None, None)
        rows = self._repo.list_paychecks(target_user_id, since_date=since_d, until_date=until_d)
        return [PaycheckRead.model_validate(r) for r in rows]

    def update_paycheck(
        self,
        actor_user_id: str,
        target_user_id: str,
        paycheck_id: str,
        payload: PaycheckUpdate,
    ) -> PaycheckRead:
        """Edit an existing paycheck entry belonging to target_user_id and reconcile linked account balances."""
        self._enforce_tenant(actor_user_id, target_user_id)
        rec = self._repo.get_paycheck(target_user_id, paycheck_id)
        if rec is None:
            raise NotFoundError("Paycheck record not found.", code="PAYCHECK_NOT_FOUND")
        fields_set = payload.model_fields_set
        if payload.income_source_id is not None:
            src = self._repo.get_source(target_user_id, payload.income_source_id)
            if src is None:
                raise NotFoundError("Income source not found.", code="INCOME_SOURCE_NOT_FOUND")
            rec.income_source_id = src.id

        old_amount = quantize_money(rec.net_amount)
        old_account_id = rec.payment_account_id
        new_amount = (
            quantize_money(payload.net_amount) if payload.net_amount is not None else old_amount
        )
        new_account_id = (
            payload.payment_account_id if "payment_account_id" in fields_set else old_account_id
        )

        if new_account_id != old_account_id or new_amount != old_amount:
            self._verify_account(target_user_id, new_account_id)
            account_svc = self._account_service()
            if account_svc is not None:
                if old_account_id is not None:
                    account_svc.reverse_income_from_account(
                        target_user_id, old_account_id, old_amount
                    )
                if new_account_id is not None:
                    account_svc.apply_income_to_account(
                        target_user_id, new_account_id, new_amount
                    )

        rec.payment_account_id = new_account_id
        if payload.pay_date is not None:
            rec.pay_date = payload.pay_date
        rec.net_amount = new_amount
        if "gross_amount" in fields_set:
            rec.gross_amount = (
                quantize_money(payload.gross_amount) if payload.gross_amount is not None else None
            )
        if "hours_worked" in fields_set:
            rec.hours_worked = payload.hours_worked
        return PaycheckRead.model_validate(self._repo.save_paycheck(rec))

    def delete_paycheck(self, actor_user_id: str, target_user_id: str, paycheck_id: str) -> None:
        """Completely delete a paycheck entry belonging to target_user_id and reverse its account deposit."""
        self._enforce_tenant(actor_user_id, target_user_id)
        rec = self._repo.get_paycheck(target_user_id, paycheck_id)
        if rec is None:
            raise NotFoundError("Paycheck record not found.", code="PAYCHECK_NOT_FOUND")
        if rec.payment_account_id is not None:
            account_svc = self._account_service()
            if account_svc is not None:
                account_svc.reverse_income_from_account(
                    target_user_id, rec.payment_account_id, quantize_money(rec.net_amount)
                )
        self._repo.delete_paycheck(rec)

    def record_gig_job(
        self, actor_user_id: str, target_user_id: str, payload: GigJobCreate
    ) -> GigJobRead:
        """Record an individual gig/bit-work job, normalize to base currency, and deposit into target account if set."""
        self._enforce_tenant(actor_user_id, target_user_id)
        src = self._resolve_or_create_default_source(
            target_user_id,
            payload.income_source_id,
            preferred_structure="gig_bit_work",
            default_name="Gig / Bit Work",
            default_projection="monthly_actuals",
        )
        resolved_account_id = (
            payload.payment_account_id
            if "payment_account_id" in payload.model_fields_set
            else src.payment_account_id
        )
        base_amount = normalize_currency_amount(payload.net_amount, payload.fx_rate_to_base)
        if resolved_account_id is not None:
            account_svc = self._account_service()
            if account_svc is not None:
                account_svc.apply_income_to_account(
                    target_user_id, resolved_account_id, base_amount
                )
        clean_label = payload.label.strip() if payload.label and payload.label.strip() else "Gig / Bit Work"
        job = self._repo.create_gig_job(
            user_id=target_user_id,
            income_source_id=src.id,
            payment_account_id=resolved_account_id,
            job_date=payload.job_date or date.today(),
            label=clean_label,
            hourly_rate=payload.hourly_rate,
            hours_worked=payload.hours_worked,
            net_amount=quantize_money(payload.net_amount),
            currency=payload.currency,
            base_currency_amount=base_amount,
        )
        return GigJobRead.model_validate(job)

    def list_gig_jobs(
        self,
        actor_user_id: str,
        target_user_id: str,
        *,
        month_year: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> list[GigJobRead]:
        """List gig/bit-work entries for target_user_id, optionally filtered by YYYY-MM or date range."""
        self._enforce_tenant(actor_user_id, target_user_id)
        if start_date is not None or end_date is not None:
            since_d, until_d = start_date, end_date
        else:
            since_d, until_d = _month_bounds(month_year) if month_year else (None, None)
        rows = self._repo.list_gig_jobs(target_user_id, since_date=since_d, until_date=until_d)
        return [GigJobRead.model_validate(r) for r in rows]

    def update_gig_job(
        self,
        actor_user_id: str,
        target_user_id: str,
        job_id: str,
        payload: GigJobUpdate,
    ) -> GigJobRead:
        """Edit an existing gig/bit-work entry belonging to target_user_id and reconcile linked account balances."""
        self._enforce_tenant(actor_user_id, target_user_id)
        job = self._repo.get_gig_job(target_user_id, job_id)
        if job is None:
            raise NotFoundError("Gig job record not found.", code="GIG_JOB_NOT_FOUND")
        fields_set = payload.model_fields_set
        if payload.income_source_id is not None:
            src = self._repo.get_source(target_user_id, payload.income_source_id)
            if src is None:
                raise NotFoundError("Income source not found.", code="INCOME_SOURCE_NOT_FOUND")
            job.income_source_id = src.id

        old_base_amount = quantize_money(job.base_currency_amount)
        old_account_id = job.payment_account_id
        if payload.net_amount is not None or payload.fx_rate_to_base is not None:
            new_net = (
                quantize_money(payload.net_amount)
                if payload.net_amount is not None
                else job.net_amount
            )
            fx = (
                payload.fx_rate_to_base
                if payload.fx_rate_to_base is not None
                else Decimal("1.0000")
            )
            new_base_amount = normalize_currency_amount(new_net, fx)
        else:
            new_net = job.net_amount
            new_base_amount = old_base_amount

        new_account_id = (
            payload.payment_account_id if "payment_account_id" in fields_set else old_account_id
        )

        if new_account_id != old_account_id or new_base_amount != old_base_amount:
            self._verify_account(target_user_id, new_account_id)
            account_svc = self._account_service()
            if account_svc is not None:
                if old_account_id is not None:
                    account_svc.reverse_income_from_account(
                        target_user_id, old_account_id, old_base_amount
                    )
                if new_account_id is not None:
                    account_svc.apply_income_to_account(
                        target_user_id, new_account_id, new_base_amount
                    )

        job.payment_account_id = new_account_id
        if payload.job_date is not None:
            job.job_date = payload.job_date
        if payload.label is not None:
            job.label = payload.label.strip() or "Gig / Bit Work"
        if "hourly_rate" in fields_set:
            job.hourly_rate = payload.hourly_rate
        if "hours_worked" in fields_set:
            job.hours_worked = payload.hours_worked
        if payload.currency is not None:
            job.currency = payload.currency.upper()
        job.net_amount = new_net
        job.base_currency_amount = new_base_amount
        return GigJobRead.model_validate(self._repo.save_gig_job(job))

    def delete_gig_job(self, actor_user_id: str, target_user_id: str, job_id: str) -> None:
        """Completely delete a gig/bit-work entry belonging to target_user_id and reverse its account deposit."""
        self._enforce_tenant(actor_user_id, target_user_id)
        job = self._repo.get_gig_job(target_user_id, job_id)
        if job is None:
            raise NotFoundError("Gig job record not found.", code="GIG_JOB_NOT_FOUND")
        if job.payment_account_id is not None:
            account_svc = self._account_service()
            if account_svc is not None:
                account_svc.reverse_income_from_account(
                    target_user_id,
                    job.payment_account_id,
                    quantize_money(job.base_currency_amount),
                )
        self._repo.delete_gig_job(job)

    def forecast_shortfall(
        self,
        actor_user_id: str,
        target_user_id: str,
        payload: ShortfallForecastRequest,
        *,
        as_of: date | None = None,
    ) -> ShortfallForecastResponse:
        """Forecast upcoming weekly/monthly take-home pay from scheduled hours vs expense baseline."""
        self._enforce_tenant(actor_user_id, target_user_id)
        src = self._repo.get_source(target_user_id, payload.income_source_id)
        if src is None:
            raise NotFoundError("Income source not found.", code="INCOME_SOURCE_NOT_FOUND")
        ref_date = as_of or date.today()
        since = ref_date - timedelta(days=src.lookback_days)
        paychecks = self._repo.list_paychecks(
            target_user_id, income_source_id=src.id, since_date=since, until_date=ref_date
        )
        jobs = self._repo.list_gig_jobs(
            target_user_id, income_source_id=src.id, since_date=since, until_date=ref_date
        )
        entries: list[tuple[Decimal, Decimal | None]] = [
            (p.net_amount, p.hours_worked) for p in paychecks
        ] + [(j.base_currency_amount, j.hours_worked) for j in jobs]
        rate = compute_effective_hourly_rate(entries)
        if rate is None:
            raise ValidationError(
                "No historical hours_worked records found in lookback window to extrapolate rate.",
                code="INSUFFICIENT_HOURLY_HISTORY",
            )
        weekly, monthly, delta, has_shortfall = forecast_schedule_shortfall(
            effective_hourly_rate=rate,
            scheduled_weekly_hours=payload.scheduled_weekly_hours,
            weekly_expense_baseline=payload.weekly_expense_baseline,
        )
        return ShortfallForecastResponse(
            effective_hourly_take_home_rate=rate,
            projected_weekly_pay=weekly,
            projected_monthly_pay=monthly,
            weekly_expense_baseline=quantize_money(payload.weekly_expense_baseline),
            weekly_surplus_or_shortfall=delta,
            has_shortfall=has_shortfall,
        )

    def get_monthly_cash_flow(
        self,
        actor_user_id: str,
        target_user_id: str,
        month_year: str,
        *,
        allow_delegated_read: bool = False,
    ) -> MonthlyCashFlowSummary:
        """Compute the unified MonthlyCashFlowSummary across all active income streams and expenses."""
        if not allow_delegated_read:
            self._enforce_tenant(actor_user_id, target_user_id)
        start_d, end_d = _month_bounds(month_year)
        sources = self._repo.list_sources(target_user_id, active_only=True)

        streams: list[IncomeStreamSummary] = []
        total_normalized = Decimal("0.00")
        total_actual = Decimal("0.00")
        all_hourly_entries: list[tuple[Decimal, Decimal | None]] = []

        for src in sources:
            since = end_d - timedelta(days=src.lookback_days)
            paychecks = self._repo.list_paychecks(
                target_user_id, income_source_id=src.id, since_date=since, until_date=end_d
            )
            jobs = self._repo.list_gig_jobs(
                target_user_id, income_source_id=src.id, since_date=since, until_date=end_d
            )
            month_paychecks = [p for p in paychecks if start_d <= p.pay_date <= end_d]
            month_jobs = [j for j in jobs if start_d <= j.job_date <= end_d]

            logged_month_total = quantize_money(
                sum((p.net_amount for p in month_paychecks), Decimal("0.00"))
                + sum((j.base_currency_amount for j in month_jobs), Decimal("0.00"))
            )
            all_stream_amounts = [p.net_amount for p in paychecks] + [
                j.base_currency_amount for j in jobs
            ]

            hourly_entries = [(p.net_amount, p.hours_worked) for p in paychecks] + [
                (j.base_currency_amount, j.hours_worked) for j in jobs
            ]
            all_hourly_entries.extend(hourly_entries)
            eff_rate = compute_effective_hourly_rate(hourly_entries)

            avg_check: Decimal | None = None
            if src.pay_structure == "fixed_monthly":
                fixed = quantize_money(src.fixed_monthly_amount or Decimal("0.00"))
                actual = logged_month_total if logged_month_total > Decimal("0.00") else fixed
                normalized = fixed if fixed > Decimal("0.00") else actual
            elif src.pay_structure == "biweekly_variable":
                avg_check, normalized = normalize_biweekly_net(
                    all_stream_amounts,
                    conservative_two_paycheck=(src.projection_mode == "conservative_two_paycheck"),
                )
                actual = logged_month_total
                if src.projection_mode == "monthly_actuals":
                    normalized = actual
            elif src.pay_structure == "weekly_variable":
                avg_check, normalized = normalize_weekly_net(
                    all_stream_amounts,
                    conservative_four_paycheck=(src.projection_mode == "conservative_two_paycheck"),
                )
                actual = logged_month_total
                if src.projection_mode == "monthly_actuals":
                    normalized = actual
            elif src.pay_structure == "hourly_variable":
                actual = logged_month_total
                if (
                    src.projection_mode == "hourly_extrapolation"
                    and eff_rate is not None
                    and src.target_weekly_hours is not None
                ):
                    normalized = quantize_money(eff_rate * src.target_weekly_hours * WEEKS_PER_MONTH)
                elif src.projection_mode == "monthly_actuals":
                    normalized = actual
                else:
                    avg_check, normalized = normalize_biweekly_net(
                        all_stream_amounts,
                        conservative_two_paycheck=(
                            src.projection_mode == "conservative_two_paycheck"
                        ),
                    )
            else:  # gig_bit_work
                actual = logged_month_total
                if src.projection_mode == "monthly_actuals":
                    normalized = actual
                elif (
                    src.projection_mode == "hourly_extrapolation"
                    and eff_rate is not None
                    and src.target_weekly_hours is not None
                ):
                    normalized = quantize_money(eff_rate * src.target_weekly_hours * WEEKS_PER_MONTH)
                else:
                    lookback_months = Decimal(src.lookback_days) / Decimal("30")
                    total_lookback = sum(all_stream_amounts, Decimal("0.00"))
                    normalized = (
                        quantize_money(total_lookback / lookback_months)
                        if lookback_months > 0
                        else Decimal("0.00")
                    )

            total_normalized += normalized
            total_actual += actual

            # Compute rolling-average metrics across lookback window (with fallback to latest history for future months)
            rolling_paychecks = paychecks
            rolling_jobs = jobs
            if not rolling_paychecks and not rolling_jobs and end_d > date.today():
                fallback_until = date.today()
                fallback_since = fallback_until - timedelta(days=src.lookback_days)
                rolling_paychecks = self._repo.list_paychecks(
                    target_user_id,
                    income_source_id=src.id,
                    since_date=fallback_since,
                    until_date=fallback_until,
                )
                rolling_jobs = self._repo.list_gig_jobs(
                    target_user_id,
                    income_source_id=src.id,
                    since_date=fallback_since,
                    until_date=fallback_until,
                )

            rolling_amounts = [p.net_amount for p in rolling_paychecks] + [
                j.base_currency_amount for j in rolling_jobs
            ]
            rolling_dates = [p.pay_date for p in rolling_paychecks] + [
                j.job_date for j in rolling_jobs
            ]
            last_pay_date = max(rolling_dates) if rolling_dates else None

            if rolling_amounts:
                rolling_avg_per_deposit: Decimal | None = quantize_money(
                    sum(rolling_amounts, Decimal("0.00")) / Decimal(len(rolling_amounts))
                )
            elif src.pay_structure == "fixed_monthly" and src.fixed_monthly_amount:
                rolling_avg_per_deposit = quantize_money(src.fixed_monthly_amount)
            else:
                rolling_avg_per_deposit = None

            if src.pay_structure == "fixed_monthly":
                fixed_val = quantize_money(src.fixed_monthly_amount or Decimal("0.00"))
                rolling_avg_monthly = (
                    fixed_val
                    if fixed_val > Decimal("0.00")
                    else (rolling_avg_per_deposit or Decimal("0.00"))
                )
            elif src.pay_structure == "weekly_variable":
                _, rolling_avg_monthly = normalize_weekly_net(
                    rolling_amounts, conservative_four_paycheck=False
                )
            elif src.pay_structure in {"biweekly_variable", "hourly_variable"}:
                _, rolling_avg_monthly = normalize_biweekly_net(
                    rolling_amounts, conservative_two_paycheck=False
                )
                if rolling_avg_monthly == Decimal("0.00") and normalized > Decimal("0.00"):
                    rolling_avg_monthly = normalized
            else:  # gig_bit_work
                lookback_months = Decimal(src.lookback_days) / Decimal("30")
                total_rolling = sum(rolling_amounts, Decimal("0.00"))
                rolling_avg_monthly = (
                    quantize_money(total_rolling / lookback_months)
                    if lookback_months > 0
                    else Decimal("0.00")
                )

            streams.append(
                IncomeStreamSummary(
                    source_id=src.id,
                    name=src.name,
                    pay_structure=src.pay_structure,  # type: ignore[arg-type]
                    projection_mode=src.projection_mode,  # type: ignore[arg-type]
                    normalized_monthly_net=normalized,
                    average_net_paycheck=avg_check,
                    rolling_average_monthly=rolling_avg_monthly,
                    rolling_average_per_deposit=rolling_avg_per_deposit,
                    last_pay_date=last_pay_date,
                    effective_hourly_rate=eff_rate,
                    actual_month_total=actual,
                )
            )

        expenses = quantize_money(self._repo.sum_monthly_expenses(target_user_id, start_d, end_d))
        total_normalized = quantize_money(total_normalized)
        total_actual = quantize_money(total_actual)
        return MonthlyCashFlowSummary(
            month_year=month_year,
            normalized_monthly_net_income=total_normalized,
            actual_monthly_income=total_actual,
            total_monthly_expenses=expenses,
            net_monthly_cash_flow=quantize_money(total_normalized - expenses),
            effective_hourly_take_home_rate=compute_effective_hourly_rate(all_hourly_entries),
            streams=streams,
        )
