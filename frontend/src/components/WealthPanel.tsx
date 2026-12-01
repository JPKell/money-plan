"use client";
/**
 * Purpose: Interactive Savings Goals, Surplus Allocation, Investment Portfolio, and Compound Growth panel with visual chart.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/WealthPanel.test.tsx
 * Invariants: Uses step="any"; never clears forms on error; renders Decimal-accurate projections and compound growth graph.
 */

import { useMemo, useState, type FormEvent } from "react";
import { formatCurrency, getAllowedDateBounds } from "../lib/format";
import type {
  AssetAllocationSlice,
  AssetClass,
  CompoundingFrequency,
  GoalType,
  GrowthPoint,
  GrowthProjection,
  InvestmentHoldingCreate,
  InvestmentHoldingRead,
  InvestmentHoldingUpdate,
  InvestmentSnapshotCreate,
  NetWorthSnapshot,
  SavingsContributionCreate,
  SavingsGoalCreate,
  SavingsGoalRead,
  SavingsGoalUpdate,
  SuggestionField,
  SuggestionItem,
  SurplusAllocationPlan,
  SurplusAllocationRequest,
} from "../types/api";
import { AutocompleteInput } from "./AutocompleteInput";
import { CollapsibleCard } from "./CollapsibleCard";
import { LineChartCard } from "./ProgressCharts";

interface CompoundHoldingSpec {
  asset_class: AssetClass;
  current_value: number;
  expected_annual_return_pct: number;
  monthly_contribution: number;
  compounding_frequency: CompoundingFrequency;
}

/**
 * Mirror backend app/utils/investment_math.py compound growth projection for instant filtered & What-If forecasts.
 */
function computeCompoundProjection(
  specs: CompoundHoldingSpec[],
  rawYears: number,
): GrowthProjection {
  const years = Math.min(50, Math.max(1, Math.trunc(rawYears) || 1));
  const values = specs.map((s) => (Number.isFinite(s.current_value) ? Math.max(0, s.current_value) : 0));
  const startingValue = values.reduce((acc, v) => acc + v, 0);
  const totalMonthly = specs.reduce(
    (acc, s) => acc + (Number.isFinite(s.monthly_contribution) ? Math.max(0, s.monthly_contribution) : 0),
    0,
  );
  let cumulativePrincipal = startingValue;

  const byClass = new Map<AssetClass, number>();
  for (let i = 0; i < specs.length; i += 1) {
    const cls = specs[i]!.asset_class;
    byClass.set(cls, (byClass.get(cls) ?? 0) + values[i]!);
  }

  const timeline: GrowthPoint[] = [];
  for (let yr = 1; yr <= years; yr += 1) {
    for (let monthInYear = 1; monthInYear <= 12; monthInYear += 1) {
      for (let idx = 0; idx < specs.length; idx += 1) {
        const spec = specs[idx]!;
        const contrib = Number.isFinite(spec.monthly_contribution)
          ? Math.max(0, spec.monthly_contribution)
          : 0;
        values[idx] = values[idx]! + contrib;
        cumulativePrincipal += contrib;
        const annualRate = (Number.isFinite(spec.expected_annual_return_pct) ? spec.expected_annual_return_pct : 0) / 100;
        if (spec.compounding_frequency === "annually") {
          if (monthInYear === 12) {
            values[idx] = values[idx]! * (1 + annualRate);
          }
        } else if (spec.compounding_frequency === "quarterly") {
          if (monthInYear === 3 || monthInYear === 6 || monthInYear === 9 || monthInYear === 12) {
            values[idx] = values[idx]! * (1 + annualRate / 4);
          }
        } else {
          values[idx] = values[idx]! * (1 + annualRate / 12);
        }
      }
    }
    const totalVal = values.reduce((acc, v) => acc + v, 0);
    const returns = totalVal - cumulativePrincipal;
    timeline.push({
      year: yr,
      total_value: totalVal.toFixed(2),
      total_principal_contributed: cumulativePrincipal.toFixed(2),
      compounded_returns: returns.toFixed(2),
    });
  }

  const finalPoint = timeline[timeline.length - 1] ?? {
    year: years,
    total_value: startingValue.toFixed(2),
    total_principal_contributed: startingValue.toFixed(2),
    compounded_returns: "0.00",
  };

  const slices: AssetAllocationSlice[] = Array.from(byClass.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([asset_class, val]) => ({
      asset_class,
      current_value: val.toFixed(2),
      allocation_pct: startingValue > 0 ? ((val / startingValue) * 100).toFixed(2) : "0.00",
    }));

  return {
    years,
    starting_value: startingValue.toFixed(2),
    total_monthly_contribution: totalMonthly.toFixed(2),
    ending_value: finalPoint.total_value,
    total_principal_contributed: finalPoint.total_principal_contributed,
    total_compounded_returns: finalPoint.compounded_returns,
    timeline,
    allocation_by_asset_class: slices,
  };
}

export interface WealthPanelProps {
  currency: string;
  monthYear: string;
  isAuthenticated: boolean;
  netWorth: NetWorthSnapshot | null;
  savingsGoals: SavingsGoalRead[];
  surplusPlan: SurplusAllocationPlan | null;
  investments: InvestmentHoldingRead[];
  growthProjection: GrowthProjection | null;
  onCreateSavingsGoal: (payload: SavingsGoalCreate) => Promise<boolean>;
  onUpdateSavingsGoal?: (goalId: string, payload: SavingsGoalUpdate) => Promise<boolean>;
  onDeleteSavingsGoal?: (goalId: string) => Promise<boolean>;
  onRecordContribution: (goalId: string, payload: SavingsContributionCreate) => Promise<boolean>;
  onAllocateSurplus: (payload: SurplusAllocationRequest) => Promise<boolean>;
  onCreateInvestment: (payload: InvestmentHoldingCreate) => Promise<boolean>;
  onUpdateInvestment?: (holdingId: string, payload: InvestmentHoldingUpdate) => Promise<boolean>;
  onDeleteInvestment?: (holdingId: string) => Promise<boolean>;
  onRecordSnapshot: (holdingId: string, payload: InvestmentSnapshotCreate) => Promise<boolean>;
  onForecastGrowth: (years: number) => Promise<boolean>;
  onFetchSuggestions?: (field: SuggestionField, query: string) => Promise<SuggestionItem[]>;
}

const GOAL_TYPES: Array<{ value: GoalType; label: string }> = [
  { value: "prudent_reserve", label: "Prudent Reserve" },
  { value: "sinking_fund", label: "Sinking Fund" },
  { value: "custom", label: "Custom Milestone" },
];

const ASSET_CLASSES: Array<{ value: AssetClass; label: string }> = [
  { value: "etf", label: "ETF" },
  { value: "mutual_fund", label: "Mutual Fund" },
  { value: "stock", label: "Stock" },
  { value: "bond", label: "Bond" },
  { value: "gic_cd", label: "GIC / CD" },
  { value: "retirement_account", label: "Retirement Account" },
  { value: "other", label: "Other" },
];

export function WealthPanel({
  currency,
  monthYear,
  isAuthenticated,
  netWorth,
  savingsGoals,
  surplusPlan,
  investments,
  growthProjection,
  onCreateSavingsGoal,
  onUpdateSavingsGoal,
  onDeleteSavingsGoal,
  onRecordContribution,
  onAllocateSurplus,
  onCreateInvestment,
  onUpdateInvestment,
  onDeleteInvestment,
  onRecordSnapshot,
  onForecastGrowth,
  onFetchSuggestions,
}: WealthPanelProps) {
  const { minDate, maxDate } = getAllowedDateBounds();
  const defaultDate = `${monthYear}-15`;

  const [goalName, setGoalName] = useState("");
  const [goalType, setGoalType] = useState<GoalType>("prudent_reserve");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalCurrent, setGoalCurrent] = useState("0.00");
  const [goalTargetDate, setGoalTargetDate] = useState("");
  const [contribAmounts, setContribAmounts] = useState<Record<string, string>>({});

  const [savingsPct, setSavingsPct] = useState("50");
  const [investmentPct, setInvestmentPct] = useState("20");
  const [extraDebtPct, setExtraDebtPct] = useState("30");

  const [accountName, setAccountName] = useState("");
  const [assetClass, setAssetClass] = useState<AssetClass>("etf");
  const [ticker, setTicker] = useState("");
  const [currentValue, setCurrentValue] = useState("");
  const [annualReturn, setAnnualReturn] = useState("7.00");
  const [monthlyContrib, setMonthlyContrib] = useState("200.00");
  const [compounding, setCompounding] = useState<CompoundingFrequency>("monthly");
  const [snapshotValues, setSnapshotValues] = useState<Record<string, string>>({});

  const [forecastYears, setForecastYears] = useState("10");
  // null means "All investments"; non-null array means user selected specific holding IDs
  const [selectedForecastIds, setSelectedForecastIds] = useState<string[] | null>(null);

  // What-If standalone compound calculator state
  const [whatIfAmount, setWhatIfAmount] = useState("10000");
  const [whatIfRate, setWhatIfRate] = useState("7");
  const [whatIfYears, setWhatIfYears] = useState("10");
  const [whatIfMonthly, setWhatIfMonthly] = useState("0");
  const [whatIfCompounding, setWhatIfCompounding] = useState<CompoundingFrequency>("monthly");

  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [goalEditDraft, setGoalEditDraft] = useState<{
    name: string;
    goal_type: GoalType;
    target_amount: string;
    current_amount: string;
    target_date: string;
  } | null>(null);
  const [editingHoldingId, setEditingHoldingId] = useState<string | null>(null);
  const [holdingEditDraft, setHoldingEditDraft] = useState<{
    account_name: string;
    asset_class: AssetClass;
    ticker_or_label: string;
    current_value: string;
    expected_annual_return_pct: string;
    monthly_contribution: string;
  } | null>(null);

  async function handleAddGoal(e: FormEvent): Promise<void> {
    e.preventDefault();
    const ok = await onCreateSavingsGoal({
      name: goalName.trim(),
      goal_type: goalType,
      target_amount: goalTarget,
      current_amount: goalCurrent || "0.00",
      target_date: goalTargetDate || null,
    });
    if (ok) {
      setGoalName("");
      setGoalTarget("");
      setGoalCurrent("0.00");
      setGoalTargetDate("");
    }
  }

  async function handleContribute(goalId: string): Promise<void> {
    const amount = contribAmounts[goalId];
    if (!amount) return;
    const ok = await onRecordContribution(goalId, {
      amount,
      contributed_at: defaultDate,
      notes: "Manual savings contribution",
    });
    if (ok) {
      setContribAmounts((prev) => ({ ...prev, [goalId]: "" }));
    }
  }

  async function handleSurplus(e: FormEvent): Promise<void> {
    e.preventDefault();
    await onAllocateSurplus({
      month_year: monthYear,
      savings_pct: savingsPct,
      investment_pct: investmentPct,
      extra_debt_pct: extraDebtPct,
    });
  }

  async function handleAddInvestment(e: FormEvent): Promise<void> {
    e.preventDefault();
    const ok = await onCreateInvestment({
      account_name: accountName.trim(),
      asset_class: assetClass,
      ticker_or_label: ticker.trim(),
      current_value: currentValue,
      expected_annual_return_pct: annualReturn || "0",
      monthly_contribution: monthlyContrib || "0.00",
      currency,
      compounding_frequency: compounding,
    });
    if (ok) {
      setAccountName("");
      setTicker("");
      setCurrentValue("");
    }
  }

  async function handleSnapshot(holdingId: string): Promise<void> {
    const val = snapshotValues[holdingId];
    if (!val) return;
    const ok = await onRecordSnapshot(holdingId, {
      recorded_at: defaultDate,
      value: val,
      contribution_amount: "0.00",
    });
    if (ok) {
      setSnapshotValues((prev) => ({ ...prev, [holdingId]: "" }));
    }
  }

  async function handleForecast(e: FormEvent): Promise<void> {
    e.preventDefault();
    await onForecastGrowth(Number(forecastYears) || 10);
  }

  function handleToggleForecastHolding(holdingId: string): void {
    setSelectedForecastIds((prev) => {
      if (prev === null) {
        // From "All", clicking one holding isolates that single holding in 1 click
        return [holdingId];
      }
      if (prev.includes(holdingId)) {
        const next = prev.filter((id) => id !== holdingId);
        return next.length === 0 ? null : next;
      }
      return [...prev, holdingId];
    });
  }

  // Keep selected IDs aligned with currently existing investments
  const activeSelectedIds = useMemo(() => {
    if (selectedForecastIds === null) return null;
    const valid = selectedForecastIds.filter((id) => investments.some((h) => h.id === id));
    return valid.length === 0 ? null : valid;
  }, [selectedForecastIds, investments]);

  const effectiveProjection = useMemo<GrowthProjection | null>(() => {
    const horizon = Math.min(
      50,
      Math.max(1, growthProjection?.years ?? (Number(forecastYears) || 10)),
    );
    if (activeSelectedIds === null) {
      if (growthProjection) return growthProjection;
      if (investments.length === 0) return null;
      return computeCompoundProjection(
        investments.map((h) => ({
          asset_class: h.asset_class,
          current_value: Number(h.current_value) || 0,
          expected_annual_return_pct: Number(h.expected_annual_return_pct) || 0,
          monthly_contribution: Number(h.monthly_contribution) || 0,
          compounding_frequency: h.compounding_frequency,
        })),
        horizon,
      );
    }
    const subset = investments.filter((h) => activeSelectedIds.includes(h.id));
    if (subset.length === 0) return growthProjection;
    return computeCompoundProjection(
      subset.map((h) => ({
        asset_class: h.asset_class,
        current_value: Number(h.current_value) || 0,
        expected_annual_return_pct: Number(h.expected_annual_return_pct) || 0,
        monthly_contribution: Number(h.monthly_contribution) || 0,
        compounding_frequency: h.compounding_frequency,
      })),
      horizon,
    );
  }, [activeSelectedIds, growthProjection, investments, forecastYears]);

  const whatIfProjection = useMemo(() => {
    const principal = Math.max(0, Number(whatIfAmount) || 0);
    const rate = Number(whatIfRate);
    const safeRate = Number.isFinite(rate) ? rate : 0;
    const yrs = Math.min(50, Math.max(1, Math.trunc(Number(whatIfYears) || 1)));
    const monthly = Math.max(0, Number(whatIfMonthly) || 0);
    return {
      rate: safeRate,
      projection: computeCompoundProjection(
        [
          {
            asset_class: "other",
            current_value: principal,
            expected_annual_return_pct: safeRate,
            monthly_contribution: monthly,
            compounding_frequency: whatIfCompounding,
          },
        ],
        yrs,
      ),
    };
  }, [whatIfAmount, whatIfRate, whatIfYears, whatIfMonthly, whatIfCompounding]);

  const growthPoints = (effectiveProjection?.timeline ?? []).map((pt) => ({
    label: `Yr ${pt.year}`,
    value: Number(pt.total_value),
    secondaryValue: Number(pt.total_principal_contributed),
  }));

  return (
    <div data-component="wealth-panel" className="space-y-6">
      {netWorth && (
        <CollapsibleCard
          cardId="wealth-net-worth-summary"
          title="Unified Net Worth Summary"
          dataHelpTitle="Unified Net Worth Summary"
          dataHelp="Total Savings + Total Investments minus active Unsecured Debt equals your Unified Net Worth."
          bodyClassName="grid grid-cols-2 gap-3 sm:grid-cols-4"
        >
          <div>
            <p className="text-xs text-slate-500">Total Savings</p>
            <p className="mt-1 text-lg font-bold text-slate-900">
              {formatCurrency(netWorth.total_savings, currency)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Total Investments</p>
            <p className="mt-1 text-lg font-bold text-slate-900">
              {formatCurrency(netWorth.total_investments, currency)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Unsecured Debt</p>
            <p className="mt-1 text-lg font-bold text-red-700">
              {formatCurrency(netWorth.total_unsecured_debt, currency)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Unified Net Worth</p>
            <p className="mt-1 text-lg font-bold text-emerald-700">
              {formatCurrency(netWorth.net_worth, currency)}
            </p>
          </div>
        </CollapsibleCard>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CollapsibleCard
          cardId="wealth-savings-goals"
          title="Savings Goals & Prudent Reserve"
          dataHelpTitle="Savings Goals & Prudent Reserve"
          dataHelp="Track your Prudent Reserve (emergency buffer), sinking funds for irregular costs, and custom savings milestones. Enter positive or negative amounts in Record to log deposits or withdrawals."
          bodyClassName="space-y-4"
        >
          <form onSubmit={(e) => void handleAddGoal(e)} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                aria-label="Savings Goal Name"
                type="text"
                required
                placeholder="e.g., 3-Month Prudent Reserve"
                value={goalName}
                onChange={(e) => setGoalName(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                aria-label="Savings Goal Type"
                value={goalType}
                onChange={(e) => setGoalType(e.target.value as GoalType)}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {GOAL_TYPES.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                aria-label="Goal Target Amount"
                type="number"
                step="any"
                min="0.01"
                required
                placeholder="Target ($)"
                value={goalTarget}
                onChange={(e) => setGoalTarget(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                aria-label="Goal Current Amount"
                type="number"
                step="any"
                min="0"
                placeholder="Starting ($)"
                value={goalCurrent}
                onChange={(e) => setGoalCurrent(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                aria-label="Goal Target Date"
                type="date"
                min={minDate}
                max={maxDate}
                value={goalTargetDate}
                onChange={(e) => setGoalTargetDate(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={!isAuthenticated}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Add Savings Goal
            </button>
          </form>

          {savingsGoals.length > 0 && (
            <ul className="space-y-3 border-t border-slate-100 pt-3">
              {savingsGoals.map((goal) => {
                const pct = Math.min(100, Math.max(0, Number(goal.percent_funded)));
                const isEditingGoal = editingGoalId === goal.id && goalEditDraft !== null;
                if (isEditingGoal) {
                  return (
                    <li key={goal.id} className="space-y-2 rounded-lg bg-slate-50 p-3">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          aria-label={`Edit name for ${goal.name}`}
                          type="text"
                          value={goalEditDraft.name}
                          onChange={(e) =>
                            setGoalEditDraft({ ...goalEditDraft, name: e.target.value })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                        <select
                          aria-label={`Edit type for ${goal.name}`}
                          value={goalEditDraft.goal_type}
                          onChange={(e) =>
                            setGoalEditDraft({
                              ...goalEditDraft,
                              goal_type: e.target.value as GoalType,
                            })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        >
                          {GOAL_TYPES.map((g) => (
                            <option key={g.value} value={g.value}>
                              {g.label}
                            </option>
                          ))}
                        </select>
                        <input
                          aria-label={`Edit target date for ${goal.name}`}
                          type="date"
                          min={minDate}
                          max={maxDate}
                          value={goalEditDraft.target_date}
                          onChange={(e) =>
                            setGoalEditDraft({ ...goalEditDraft, target_date: e.target.value })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          aria-label={`Edit target amount for ${goal.name}`}
                          type="number"
                          step="any"
                          min="0.01"
                          value={goalEditDraft.target_amount}
                          onChange={(e) =>
                            setGoalEditDraft({ ...goalEditDraft, target_amount: e.target.value })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                        <input
                          aria-label={`Edit current amount for ${goal.name}`}
                          type="number"
                          step="any"
                          min="0"
                          value={goalEditDraft.current_amount}
                          onChange={(e) =>
                            setGoalEditDraft({ ...goalEditDraft, current_amount: e.target.value })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!onUpdateSavingsGoal || !goalEditDraft.name.trim()) return;
                            const ok = await onUpdateSavingsGoal(goal.id, {
                              name: goalEditDraft.name.trim(),
                              goal_type: goalEditDraft.goal_type,
                              target_amount: goalEditDraft.target_amount,
                              current_amount: goalEditDraft.current_amount || "0.00",
                              target_date: goalEditDraft.target_date || null,
                            });
                            if (ok) {
                              setEditingGoalId(null);
                              setGoalEditDraft(null);
                            }
                          }}
                          className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white"
                        >
                          Save Goal
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingGoalId(null);
                            setGoalEditDraft(null);
                          }}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </li>
                  );
                }
                return (
                  <li key={goal.id} className="space-y-2 rounded-lg bg-slate-50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-semibold text-slate-900">
                        {goal.name}{" "}
                        <span className="ml-1 rounded bg-white px-1.5 py-0.5 text-xs font-normal text-slate-500">
                          {goal.goal_type}
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-slate-700">
                          {formatCurrency(goal.current_amount, currency)} /{" "}
                          {formatCurrency(goal.target_amount, currency)} ({goal.percent_funded}%)
                        </span>
                        {onUpdateSavingsGoal && (
                          <button
                            type="button"
                            disabled={!isAuthenticated}
                            onClick={() => {
                              setEditingGoalId(goal.id);
                              setGoalEditDraft({
                                name: goal.name,
                                goal_type: goal.goal_type,
                                target_amount: goal.target_amount,
                                current_amount: goal.current_amount,
                                target_date: goal.target_date ?? "",
                              });
                            }}
                            className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50"
                          >
                            Edit
                          </button>
                        )}
                        {onDeleteSavingsGoal && (
                          <button
                            type="button"
                            disabled={!isAuthenticated}
                            onClick={() => void onDeleteSavingsGoal(goal.id)}
                            className="rounded border border-red-200 bg-white px-2 py-0.5 text-xs text-red-700 hover:bg-red-50"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-emerald-600"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span>
                        Remaining: {formatCurrency(goal.remaining_amount, currency)}
                        {goal.required_monthly_savings &&
                          ` • Need ${formatCurrency(goal.required_monthly_savings, currency)}/mo`}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          aria-label={`Contribution for ${goal.name}`}
                          type="number"
                          step="any"
                          placeholder="+/- $"
                          value={contribAmounts[goal.id] ?? ""}
                          onChange={(e) =>
                            setContribAmounts((prev) => ({ ...prev, [goal.id]: e.target.value }))
                          }
                          className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleContribute(goal.id)}
                          className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500"
                        >
                          Record
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CollapsibleCard>

        <CollapsibleCard
          cardId="wealth-surplus-planner"
          title={`Surplus Allocation Planner (${monthYear})`}
          dataHelpTitle="Surplus Allocation Planner"
          dataHelp="Partitions your Spending Plan's unallocated surplus across Savings, Investments, and Extra Debt Payments (must sum to 100%) without double-counting."
          bodyClassName="space-y-4"
        >
          <form onSubmit={(e) => void handleSurplus(e)} className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <label className="text-xs font-medium text-slate-700">
                Savings %
                <input
                  aria-label="Savings Allocation Percent"
                  type="number"
                  step="any"
                  min="0"
                  max="100"
                  value={savingsPct}
                  onChange={(e) => setSavingsPct(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Investments %
                <input
                  aria-label="Investment Allocation Percent"
                  type="number"
                  step="any"
                  min="0"
                  max="100"
                  value={investmentPct}
                  onChange={(e) => setInvestmentPct(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Extra Debt %
                <input
                  aria-label="Extra Debt Allocation Percent"
                  type="number"
                  step="any"
                  min="0"
                  max="100"
                  value={extraDebtPct}
                  onChange={(e) => setExtraDebtPct(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={!isAuthenticated}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              Calculate Surplus Split
            </button>
          </form>

          {surplusPlan && (
            <div className="space-y-2 rounded-lg bg-slate-50 p-4 text-sm">
              <p className="font-semibold text-slate-900">
                Available Surplus: {formatCurrency(surplusPlan.available_surplus, currency)}
              </p>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="text-slate-500">To Savings:</span>{" "}
                  <strong>{formatCurrency(surplusPlan.to_savings_goals, currency)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">To Investments:</span>{" "}
                  <strong>{formatCurrency(surplusPlan.to_investments, currency)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">To Extra Debt:</span>{" "}
                  <strong>{formatCurrency(surplusPlan.to_extra_debt_payment, currency)}</strong>
                </div>
              </div>
            </div>
          )}
        </CollapsibleCard>
      </div>

      <div
        data-help-title="Compound Portfolio Growth"
        data-help="Compares projected total investment portfolio value against cumulative principal contributed over your chosen horizon."
      >
        <LineChartCard
          title="Compound Portfolio Growth Projection"
          currency={currency}
          primaryLabel="Projected Value"
          secondaryLabel="Principal Contributed"
          points={growthPoints}
          emptyMessage="Add investment holdings below to chart growth."
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CollapsibleCard
          cardId="wealth-investment-holdings"
          title="Investment Holdings"
          dataHelpTitle="Investment Holdings"
          dataHelp="Track long-term accounts (TFSA, RRSP, ETFs, GICs) with expected annual return, monthly contribution, and compounding frequency. Use Snapshot to update current market value."
          bodyClassName="space-y-4"
        >
          <form onSubmit={(e) => void handleAddInvestment(e)} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <AutocompleteInput
                aria-label="Investment Account Name"
                required
                placeholder="Account (e.g., Roth IRA)"
                value={accountName}
                onChange={setAccountName}
                onFetchSuggestions={
                  onFetchSuggestions
                    ? (q) => onFetchSuggestions("investment_account", q)
                    : undefined
                }
                localSuggestions={investments.map((i) => i.account_name)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                aria-label="Asset Class"
                value={assetClass}
                onChange={(e) => setAssetClass(e.target.value as AssetClass)}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {ASSET_CLASSES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <AutocompleteInput
                aria-label="Ticker or Label"
                required
                placeholder="Ticker (e.g., VTI)"
                value={ticker}
                onChange={setTicker}
                onFetchSuggestions={
                  onFetchSuggestions
                    ? (q) => onFetchSuggestions("investment_ticker", q)
                    : undefined
                }
                localSuggestions={investments.map((i) => i.ticker_or_label)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <input
                aria-label="Current Value"
                type="number"
                step="any"
                min="0"
                required
                placeholder="Current ($)"
                value={currentValue}
                onChange={(e) => setCurrentValue(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                aria-label="Expected Annual Return"
                type="number"
                step="any"
                placeholder="Return %"
                value={annualReturn}
                onChange={(e) => setAnnualReturn(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                aria-label="Monthly Contribution"
                type="number"
                step="any"
                min="0"
                placeholder="Monthly ($)"
                value={monthlyContrib}
                onChange={(e) => setMonthlyContrib(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                aria-label="Compounding Frequency"
                value={compounding}
                onChange={(e) => setCompounding(e.target.value as CompoundingFrequency)}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="annually">Annually</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={!isAuthenticated}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Add Holding
            </button>
          </form>

          {investments.length > 0 && (
            <ul className="divide-y divide-slate-100 border-t border-slate-100 pt-2 text-sm">
              {investments.map((h) => {
                const isEditingHolding = editingHoldingId === h.id && holdingEditDraft !== null;
                if (isEditingHolding) {
                  return (
                    <li key={h.id} className="space-y-2 rounded-lg bg-slate-50 p-2.5 my-1">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          aria-label={`Edit account for ${h.ticker_or_label}`}
                          type="text"
                          value={holdingEditDraft.account_name}
                          onChange={(e) =>
                            setHoldingEditDraft({
                              ...holdingEditDraft,
                              account_name: e.target.value,
                            })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                        <input
                          aria-label={`Edit ticker for ${h.ticker_or_label}`}
                          type="text"
                          value={holdingEditDraft.ticker_or_label}
                          onChange={(e) =>
                            setHoldingEditDraft({
                              ...holdingEditDraft,
                              ticker_or_label: e.target.value,
                            })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                        <select
                          aria-label={`Edit asset class for ${h.ticker_or_label}`}
                          value={holdingEditDraft.asset_class}
                          onChange={(e) =>
                            setHoldingEditDraft({
                              ...holdingEditDraft,
                              asset_class: e.target.value as AssetClass,
                            })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        >
                          {ASSET_CLASSES.map((c) => (
                            <option key={c.value} value={c.value}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          aria-label={`Edit value for ${h.ticker_or_label}`}
                          type="number"
                          step="any"
                          min="0"
                          value={holdingEditDraft.current_value}
                          onChange={(e) =>
                            setHoldingEditDraft({
                              ...holdingEditDraft,
                              current_value: e.target.value,
                            })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                        <input
                          aria-label={`Edit return for ${h.ticker_or_label}`}
                          type="number"
                          step="any"
                          value={holdingEditDraft.expected_annual_return_pct}
                          onChange={(e) =>
                            setHoldingEditDraft({
                              ...holdingEditDraft,
                              expected_annual_return_pct: e.target.value,
                            })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                        <input
                          aria-label={`Edit monthly contrib for ${h.ticker_or_label}`}
                          type="number"
                          step="any"
                          min="0"
                          value={holdingEditDraft.monthly_contribution}
                          onChange={(e) =>
                            setHoldingEditDraft({
                              ...holdingEditDraft,
                              monthly_contribution: e.target.value,
                            })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!onUpdateInvestment || !holdingEditDraft.ticker_or_label.trim()) return;
                            const ok = await onUpdateInvestment(h.id, {
                              account_name: holdingEditDraft.account_name.trim(),
                              asset_class: holdingEditDraft.asset_class,
                              ticker_or_label: holdingEditDraft.ticker_or_label.trim(),
                              current_value: holdingEditDraft.current_value,
                              expected_annual_return_pct:
                                holdingEditDraft.expected_annual_return_pct || "0",
                              monthly_contribution: holdingEditDraft.monthly_contribution || "0.00",
                            });
                            if (ok) {
                              setEditingHoldingId(null);
                              setHoldingEditDraft(null);
                            }
                          }}
                          className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white"
                        >
                          Save Holding
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingHoldingId(null);
                            setHoldingEditDraft(null);
                          }}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </li>
                  );
                }
                return (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <span className="font-semibold text-slate-900">{h.ticker_or_label}</span>
                      <span className="ml-2 text-xs text-slate-500">
                        {h.account_name} • {h.asset_class} • {h.expected_annual_return_pct}%/yr
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-medium">
                        {formatCurrency(h.current_value, h.currency)}
                      </span>
                      <input
                        aria-label={`Snapshot value for ${h.ticker_or_label}`}
                        type="number"
                        step="any"
                        min="0"
                        placeholder="New val"
                        value={snapshotValues[h.id] ?? ""}
                        onChange={(e) =>
                          setSnapshotValues((prev) => ({ ...prev, [h.id]: e.target.value }))
                        }
                        className="w-24 rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSnapshot(h.id)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Snapshot
                      </button>
                      {onUpdateInvestment && (
                        <button
                          type="button"
                          disabled={!isAuthenticated}
                          onClick={() => {
                            setEditingHoldingId(h.id);
                            setHoldingEditDraft({
                              account_name: h.account_name,
                              asset_class: h.asset_class,
                              ticker_or_label: h.ticker_or_label,
                              current_value: h.current_value,
                              expected_annual_return_pct: h.expected_annual_return_pct,
                              monthly_contribution: h.monthly_contribution,
                            });
                          }}
                          className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Edit
                        </button>
                      )}
                      {onDeleteInvestment && (
                        <button
                          type="button"
                          disabled={!isAuthenticated}
                          onClick={() => void onDeleteInvestment(h.id)}
                          className="rounded border border-red-200 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CollapsibleCard>

        <CollapsibleCard
          cardId="wealth-compound-forecast-table"
          title="Compound Forecast Table"
          subtitle={
            investments.length > 0
              ? activeSelectedIds === null
                ? `All ${investments.length} investment${investments.length === 1 ? "" : "s"} included`
                : `Filtered: ${activeSelectedIds.length} of ${investments.length} investment${investments.length === 1 ? "" : "s"}`
              : undefined
          }
          dataHelpTitle="Compound Forecast Table"
          dataHelp="Year-by-year breakdown of cumulative principal contributed, compounded investment returns, and total projected portfolio value. Filter by any single holding or combination of holdings."
          bodyClassName="space-y-4"
          headerActions={
            <form onSubmit={(e) => void handleForecast(e)} className="flex items-center gap-2">
              <input
                aria-label="Forecast Horizon Years"
                type="number"
                min="1"
                max="50"
                value={forecastYears}
                onChange={(e) => setForecastYears(e.target.value)}
                className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm"
              />
              <button
                type="submit"
                disabled={!isAuthenticated}
                className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                Forecast Years
              </button>
            </form>
          }
        >

          {/* Multi-Select Investment Filter Pills */}
          {investments.length > 0 && (
            <div
              role="group"
              aria-label="Filter Compound Forecast by Investment"
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                data-testid="forecast-filter-all"
                aria-pressed={activeSelectedIds === null}
                onClick={() => setSelectedForecastIds(null)}
                className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                  activeSelectedIds === null
                    ? "bg-slate-900 text-white"
                    : "border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                All ({investments.length})
              </button>
              {investments.map((h) => {
                const isIncluded =
                  activeSelectedIds !== null && activeSelectedIds.includes(h.id);
                return (
                  <button
                    key={h.id}
                    type="button"
                    data-testid={`forecast-filter-${h.id}`}
                    aria-pressed={isIncluded}
                    onClick={() => handleToggleForecastHolding(h.id)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                      isIncluded
                        ? "bg-slate-900 text-white"
                        : "border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {h.ticker_or_label || h.account_name}
                  </button>
                );
              })}
            </div>
          )}

          {effectiveProjection ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                <div>
                  <p className="text-slate-500">Projected ({effectiveProjection.years}y)</p>
                  <p
                    data-testid="forecast-ending-value"
                    className="mt-0.5 text-base font-bold text-slate-900"
                  >
                    {formatCurrency(effectiveProjection.ending_value, currency)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Principal Contributed</p>
                  <p className="mt-0.5 text-base font-bold text-slate-800">
                    {formatCurrency(effectiveProjection.total_principal_contributed, currency)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Compounded Returns</p>
                  <p className="mt-0.5 text-base font-bold text-emerald-700">
                    {formatCurrency(effectiveProjection.total_compounded_returns, currency)}
                  </p>
                </div>
              </div>

              {(effectiveProjection.allocation_by_asset_class ?? []).length > 0 && (
                <div className="flex flex-wrap gap-2 text-xs">
                  {effectiveProjection.allocation_by_asset_class?.map((slice) => (
                    <span
                      key={slice.asset_class}
                      className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700"
                    >
                      {slice.asset_class}: {slice.allocation_pct}% (
                      {formatCurrency(slice.current_value, currency)})
                    </span>
                  ))}
                </div>
              )}

              <div className="max-h-48 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-1.5">Year</th>
                      <th className="py-1.5 text-right">Principal</th>
                      <th className="py-1.5 text-right">Returns</th>
                      <th className="py-1.5 text-right">Total Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {effectiveProjection.timeline.map((pt) => (
                      <tr key={pt.year}>
                        <td className="py-1">Yr {pt.year}</td>
                        <td className="py-1 text-right">
                          {formatCurrency(pt.total_principal_contributed, currency)}
                        </td>
                        <td className="py-1 text-right text-emerald-700">
                          {formatCurrency(pt.compounded_returns, currency)}
                        </td>
                        <td className="py-1 text-right font-semibold">
                          {formatCurrency(pt.total_value, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">
              Add holdings and run a forecast to visualize multi-year compound accumulation.
            </p>
          )}
        </CollapsibleCard>
      </div>

      {/* Standalone Investment What-If Compound Calculator */}
      <CollapsibleCard
        cardId="wealth-what-if-calculator"
        className="sm:p-6"
        bodyClassName="space-y-4"
        title="Investment What-If Calculator"
        subtitle="Punch in any dollar amount, annual interest rate, and number of years to model compound growth."
        dataHelpTitle="Investment What-If Calculator"
        dataHelp="Test any hypothetical starting dollar amount, annual interest rate, optional monthly contribution, and number of years to see compounded growth year by year."
      >

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <label className="text-xs font-medium text-slate-700">
            Starting Amount ($)
            <input
              aria-label="What-If Dollar Value"
              type="number"
              step="any"
              min="0"
              value={whatIfAmount}
              onChange={(e) => setWhatIfAmount(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Interest Rate (% / yr)
            <input
              aria-label="What-If Interest Rate"
              type="number"
              step="any"
              value={whatIfRate}
              onChange={(e) => setWhatIfRate(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Years (N)
            <input
              aria-label="What-If Years"
              type="number"
              min="1"
              max="50"
              step="1"
              value={whatIfYears}
              onChange={(e) => setWhatIfYears(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Monthly Add ($)
            <input
              aria-label="What-If Monthly Contribution"
              type="number"
              step="any"
              min="0"
              value={whatIfMonthly}
              onChange={(e) => setWhatIfMonthly(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            Compounding
            <select
              aria-label="What-If Compounding"
              value={whatIfCompounding}
              onChange={(e) => setWhatIfCompounding(e.target.value as CompoundingFrequency)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annually">Annually</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs text-slate-500">
              Value After {whatIfProjection.projection.years}y
            </p>
            <p
              data-testid="whatif-ending-value"
              className="mt-1 font-mono text-base font-bold text-slate-900"
            >
              {formatCurrency(whatIfProjection.projection.ending_value, currency)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Total Principal</p>
            <p
              data-testid="whatif-principal"
              className="mt-1 font-mono text-base font-bold text-slate-800"
            >
              {formatCurrency(whatIfProjection.projection.total_principal_contributed, currency)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Total Interest Earned</p>
            <p
              data-testid="whatif-returns"
              className="mt-1 font-mono text-base font-bold text-emerald-700"
            >
              {formatCurrency(whatIfProjection.projection.total_compounded_returns, currency)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs text-slate-500">
              Year {whatIfProjection.projection.years} Passive Rate
            </p>
            <p className="mt-1 font-mono text-sm font-bold text-emerald-700">
              {formatCurrency(
                (
                  (Number(whatIfProjection.projection.ending_value) *
                    (whatIfProjection.rate / 100)) /
                  365
                ).toFixed(2),
                currency,
              )}
              /day
            </p>
          </div>
        </div>

        <div className="max-h-56 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-1.5">Year</th>
                <th className="py-1.5 text-right">Principal</th>
                <th className="py-1.5 text-right">Interest Earned</th>
                <th className="py-1.5 text-right">Total Value</th>
                <th className="py-1.5 text-right">Est. / Day</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {whatIfProjection.projection.timeline.map((pt) => {
                const perDay = (Number(pt.total_value) * (whatIfProjection.rate / 100)) / 365;
                return (
                  <tr key={pt.year}>
                    <td className="py-1">Yr {pt.year}</td>
                    <td className="py-1 text-right">
                      {formatCurrency(pt.total_principal_contributed, currency)}
                    </td>
                    <td className="py-1 text-right text-emerald-700">
                      {formatCurrency(pt.compounded_returns, currency)}
                    </td>
                    <td className="py-1 text-right font-semibold text-slate-900">
                      {formatCurrency(pt.total_value, currency)}
                    </td>
                    <td className="py-1 text-right text-emerald-700">
                      {formatCurrency(perDay.toFixed(2), currency)}/day
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CollapsibleCard>
    </div>
  );
}
