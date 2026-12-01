"""
Purpose: Orchestrate investment portfolio holdings, snapshots, compound growth curves, and net worth.
Role: service
Patterns: service-layer, structured-errors
Tests: tests/test_investment_service.py
Invariants: All calculations use Decimal; net worth aggregates savings + investments - unsecured debts.
"""

from __future__ import annotations

from decimal import Decimal

from app.repositories.debt_repository import DebtRepository
from app.repositories.investment_repository import InvestmentRepository
from app.repositories.savings_repository import SavingsRepository
from app.schemas.savings_investments import (
    AssetAllocationSlice,
    GrowthPoint,
    GrowthProjection,
    InvestmentHoldingCreate,
    InvestmentHoldingRead,
    InvestmentHoldingUpdate,
    InvestmentSnapshotCreate,
    InvestmentSnapshotRead,
    NetWorthSnapshot,
)
from app.utils.errors import AuthorizationError, NotFoundError, ValidationError
from app.utils.income_math import quantize_money
from app.utils.investment_math import HUNDRED, HoldingInput, project_compound_growth


class InvestmentService:
    """Service layer for investment holdings, multi-year compound forecasting, and net worth."""

    def __init__(
        self,
        inv_repo: InvestmentRepository,
        savings_repo: SavingsRepository,
        debt_repo: DebtRepository,
    ) -> None:
        self._investments = inv_repo
        self._savings = savings_repo
        self._debts = debt_repo

    @staticmethod
    def _enforce_tenant(actor_user_id: str, target_user_id: str) -> None:
        if actor_user_id != target_user_id:
            raise AuthorizationError("Cannot access another user's investment portfolio.")

    def create_holding(
        self, actor_user_id: str, target_user_id: str, payload: InvestmentHoldingCreate
    ) -> InvestmentHoldingRead:
        """Create a new investment holding across supported asset classes."""
        self._enforce_tenant(actor_user_id, target_user_id)
        holding = self._investments.create_holding(
            user_id=target_user_id,
            account_name=payload.account_name,
            asset_class=payload.asset_class,
            ticker_or_label=payload.ticker_or_label,
            current_value=quantize_money(payload.current_value),
            expected_annual_return_pct=payload.expected_annual_return_pct,
            monthly_contribution=quantize_money(payload.monthly_contribution),
            currency=payload.currency,
            compounding_frequency=payload.compounding_frequency,
            linked_category_id=payload.linked_category_id,
        )
        return InvestmentHoldingRead.model_validate(holding)

    def list_holdings(
        self, actor_user_id: str, target_user_id: str
    ) -> list[InvestmentHoldingRead]:
        """List investment holdings owned by target_user_id."""
        self._enforce_tenant(actor_user_id, target_user_id)
        return [
            InvestmentHoldingRead.model_validate(h)
            for h in self._investments.list_holdings(target_user_id)
        ]

    def update_holding(
        self,
        actor_user_id: str,
        target_user_id: str,
        holding_id: str,
        payload: InvestmentHoldingUpdate,
    ) -> InvestmentHoldingRead:
        """Update properties of a tenant-owned investment holding."""
        self._enforce_tenant(actor_user_id, target_user_id)
        holding = self._investments.get_holding(target_user_id, holding_id)
        if holding is None:
            raise NotFoundError("Investment holding not found.", code="HOLDING_NOT_FOUND")
        if payload.account_name is not None:
            holding.account_name = payload.account_name.strip()
        if payload.asset_class is not None:
            holding.asset_class = payload.asset_class
        if payload.ticker_or_label is not None:
            holding.ticker_or_label = payload.ticker_or_label.strip()
        if payload.current_value is not None:
            holding.current_value = quantize_money(payload.current_value)
        if payload.expected_annual_return_pct is not None:
            holding.expected_annual_return_pct = payload.expected_annual_return_pct
        if payload.monthly_contribution is not None:
            holding.monthly_contribution = quantize_money(payload.monthly_contribution)
        if payload.currency is not None:
            holding.currency = payload.currency.upper()
        if payload.compounding_frequency is not None:
            holding.compounding_frequency = payload.compounding_frequency
        return InvestmentHoldingRead.model_validate(self._investments.save_holding(holding))

    def delete_holding(self, actor_user_id: str, target_user_id: str, holding_id: str) -> None:
        """Completely delete a tenant-owned investment holding."""
        self._enforce_tenant(actor_user_id, target_user_id)
        holding = self._investments.get_holding(target_user_id, holding_id)
        if holding is None:
            raise NotFoundError("Investment holding not found.", code="HOLDING_NOT_FOUND")
        self._investments.delete_holding(holding)

    def record_snapshot(
        self,
        actor_user_id: str,
        target_user_id: str,
        holding_id: str,
        payload: InvestmentSnapshotCreate,
    ) -> InvestmentSnapshotRead:
        """Record a historical valuation checkpoint and update holding current_value."""
        self._enforce_tenant(actor_user_id, target_user_id)
        holding = self._investments.get_holding(target_user_id, holding_id)
        if holding is None:
            raise NotFoundError("Investment holding not found.", code="HOLDING_NOT_FOUND")
        snap = self._investments.create_snapshot(
            user_id=target_user_id,
            holding=holding,
            recorded_at=payload.recorded_at,
            value=quantize_money(payload.value),
            contribution_amount=quantize_money(payload.contribution_amount),
        )
        return InvestmentSnapshotRead.model_validate(snap)

    def forecast_growth(
        self, actor_user_id: str, target_user_id: str, *, years: int = 10
    ) -> GrowthProjection:
        """Project compound portfolio growth and asset-class allocation over N years."""
        self._enforce_tenant(actor_user_id, target_user_id)
        if years < 1 or years > 50:
            raise ValidationError("years must be between 1 and 50.", code="INVALID_HORIZON")
        holdings = self._investments.list_holdings(target_user_id)
        inputs = [
            HoldingInput(
                asset_class=h.asset_class,
                current_value=quantize_money(h.current_value),
                expected_annual_return_pct=h.expected_annual_return_pct,
                monthly_contribution=quantize_money(h.monthly_contribution),
                compounding_frequency=h.compounding_frequency,
            )
            for h in holdings
        ]
        timeline, by_class = project_compound_growth(inputs, years=years)
        starting_value = quantize_money(sum((h.current_value for h in holdings), Decimal("0.00")))
        total_monthly = quantize_money(
            sum((h.monthly_contribution for h in holdings), Decimal("0.00"))
        )
        final_point = timeline[-1]
        slices = [
            AssetAllocationSlice(
                asset_class=cls,  # type: ignore[arg-type]
                current_value=val,
                allocation_pct=(
                    quantize_money((val / starting_value) * HUNDRED)
                    if starting_value > Decimal("0")
                    else Decimal("0.00")
                ),
            )
            for cls, val in sorted(by_class.items(), key=lambda kv: (-kv[1], kv[0]))
        ]
        return GrowthProjection(
            years=years,
            starting_value=starting_value,
            total_monthly_contribution=total_monthly,
            ending_value=final_point.total_value,
            total_principal_contributed=final_point.total_principal_contributed,
            total_compounded_returns=final_point.compounded_returns,
            timeline=[
                GrowthPoint(
                    year=row.year,
                    total_value=row.total_value,
                    total_principal_contributed=row.total_principal_contributed,
                    compounded_returns=row.compounded_returns,
                )
                for row in timeline
            ],
            allocation_by_asset_class=slices,
        )

    def get_net_worth(self, actor_user_id: str, target_user_id: str) -> NetWorthSnapshot:
        """Aggregate savings + investment assets minus active unsecured debt."""
        self._enforce_tenant(actor_user_id, target_user_id)
        total_savings = quantize_money(
            sum((g.current_amount for g in self._savings.list_goals(target_user_id)), Decimal("0.00"))
        )
        total_investments = quantize_money(
            sum(
                (h.current_value for h in self._investments.list_holdings(target_user_id)),
                Decimal("0.00"),
            )
        )
        total_debt = quantize_money(
            sum(
                (d.balance for d in self._debts.list_debts(target_user_id, active_only=True)),
                Decimal("0.00"),
            )
        )
        total_assets = quantize_money(total_savings + total_investments)
        return NetWorthSnapshot(
            total_savings=total_savings,
            total_investments=total_investments,
            total_assets=total_assets,
            total_unsecured_debt=total_debt,
            net_worth=quantize_money(total_assets - total_debt),
        )
