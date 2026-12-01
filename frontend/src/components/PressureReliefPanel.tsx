"use client";
/**
 * Purpose: Complete, zero-duplication Pressure Relief Group (PRG) meeting view with full solvency, debt portfolio, reserve, recovery readiness, payoff tools, and exports.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/PressureReliefPanel.test.tsx
 * Invariants: Does not duplicate debt creation forms (links to Debts & Cards); surfaces all PRG meeting data and tools cleanly.
 */

import { useState, type FormEvent } from "react";
import { formatCurrency, getAllowedDateBounds } from "../lib/format";
import type {
  AmortizationSchedule,
  DebtRead,
  MonthlyCashFlowSummary,
  NetWorthSnapshot,
  PrgExportResponse,
  RolloverStrategy,
  SavingsGoalRead,
  SolvencySummary,
  SpendingPlanRead,
  StreakSummary,
  TargetDateSolution,
  TriggerPatternSummary,
  WhatIfDeltaRequest,
  WhatIfDeltaResult,
} from "../types/api";
import { CollapsibleCard } from "./CollapsibleCard";
import { LineChartCard } from "./ProgressCharts";

export interface PressureReliefPanelProps {
  currency: string;
  monthYear: string;
  isAuthenticated: boolean;
  cashFlow?: MonthlyCashFlowSummary | null;
  plan?: SpendingPlanRead | null;
  debts: DebtRead[];
  solvency: SolvencySummary | null;
  amortization: AmortizationSchedule | null;
  netWorth?: NetWorthSnapshot | null;
  savingsGoals?: SavingsGoalRead[];
  streaks?: StreakSummary | null;
  triggerSummary?: TriggerPatternSummary | null;
  targetSolution: TargetDateSolution | null;
  whatIfResult: WhatIfDeltaResult | null;
  prg: PrgExportResponse | null;
  onNavigateDebts?: () => void;
  onSimulateRollover: (strategy: RolloverStrategy, monthlyBudget?: string | null) => Promise<boolean>;
  onSolveTargetDate: (targetDate: string, strategy: RolloverStrategy) => Promise<boolean>;
  onSimulateWhatIf: (payload: WhatIfDeltaRequest) => Promise<boolean>;
  onExportPrg: () => Promise<boolean>;
  onDownloadPrgReport?: (format: "pdf" | "txt" | "excel") => void;
}

export function PressureReliefPanel({
  currency,
  monthYear,
  isAuthenticated,
  cashFlow = null,
  plan = null,
  debts,
  solvency,
  amortization,
  netWorth = null,
  savingsGoals = [],
  streaks = null,
  triggerSummary = null,
  targetSolution,
  whatIfResult,
  prg,
  onNavigateDebts,
  onSimulateRollover,
  onSolveTargetDate,
  onSimulateWhatIf,
  onExportPrg,
  onDownloadPrgReport,
}: PressureReliefPanelProps) {
  const { minDate, maxDate } = getAllowedDateBounds();
  const [strategy, setStrategy] = useState<RolloverStrategy>("avalanche");
  const [monthlyBudget, setMonthlyBudget] = useState("");
  const [targetDate, setTargetDate] = useState("2028-11-01");
  const [deltaPmt, setDeltaPmt] = useState("100.00");
  const [deltaCharge, setDeltaCharge] = useState("0.00");
  const [copied, setCopied] = useState(false);

  const activeDebts = debts.filter((d) => d.status === "active");
  const totalEstMonthlyInterest = activeDebts.reduce(
    (sum, d) => sum + (Number(d.balance) * Number(d.apr)) / 100 / 12,
    0,
  );
  const prudentReserve = savingsGoals.find((g) => g.goal_type === "prudent_reserve");
  const netMarginNum = Number(solvency?.net_monthly_margin ?? 0);
  const plannedDebtNum = Number(solvency?.total_planned_debt_payments ?? 0);
  const marginAfterDebt = netMarginNum - plannedDebtNum;

  const solvencyBadge =
    marginAfterDebt < 0
      ? { label: "Deficit — Needs Relief Plan", cls: "bg-red-50 text-red-700" }
      : marginAfterDebt < 250
        ? { label: "Tight Margin", cls: "bg-amber-50 text-amber-900" }
        : { label: "Solvent Monthly Margin", cls: "bg-emerald-50 text-emerald-700" };

  async function handleRollover(e: FormEvent): Promise<void> {
    e.preventDefault();
    await onSimulateRollover(strategy, monthlyBudget || null);
  }

  async function handleTargetSolve(e: FormEvent): Promise<void> {
    e.preventDefault();
    await onSolveTargetDate(targetDate, strategy);
  }

  async function handleWhatIf(e: FormEvent): Promise<void> {
    e.preventDefault();
    await onSimulateWhatIf({
      strategy,
      delta_monthly_payment: deltaPmt || "0.00",
      delta_new_charge: deltaCharge || "0.00",
    });
  }

  async function handleCopyMarkdown(): Promise<void> {
    if (!prg?.markdown || typeof navigator === "undefined" || !navigator.clipboard) return;
    await navigator.clipboard.writeText(prg.markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const payoffPoints = (amortization?.schedule ?? [])
    .filter((_, idx, arr) => arr.length <= 24 || idx % Math.ceil(arr.length / 24) === 0 || idx === arr.length - 1)
    .map((step) => ({
      label: step.payment_date.slice(0, 7),
      value: Number(step.remaining_balance),
    }));

  return (
    <div data-component="pressure-relief-panel" className="space-y-6">
      {/* PRG Meeting Header & Export Bar */}
      <CollapsibleCard
        cardId="prg-meeting-sheet"
        className="sm:p-6"
        bodyClassName="space-y-4"
        dataHelpTitle="Pressure Relief Group (PRG) Sheet"
        dataHelp="Complete read-only briefing for a PRG meeting: solvency, living costs, active unsecured debt portfolio, prudent reserve, abstinence streak, and one-click Markdown/PDF/Excel/TXT exports. Edit debts on the Debts & Cards tab."
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>Pressure Relief Group (PRG) Meeting Sheet — {monthYear}</span>
            {solvency && (
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${solvencyBadge.cls}`}>
                {solvencyBadge.label}
              </span>
            )}
          </span>
        }
        titleClassName="text-lg font-semibold text-slate-900"
        headerActions={
          <div className="flex flex-wrap gap-2">
            {onNavigateDebts && (
              <button
                type="button"
                onClick={onNavigateDebts}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Manage Debts &amp; Payments →
              </button>
            )}
            <button
              type="button"
              disabled={!isAuthenticated}
              onClick={() => void onExportPrg()}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              Generate PRG Markdown
            </button>
            {onDownloadPrgReport && (
              <>
                <button
                  type="button"
                  onClick={() => onDownloadPrgReport("pdf")}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadPrgReport("excel")}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Excel
                </button>
                <button
                  type="button"
                  onClick={() => onDownloadPrgReport("txt")}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  TXT
                </button>
              </>
            )}
          </div>
        }
      >

        {/* Complete Solvency & Living Costs Snapshot */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div
            data-help-title="Monthly Net Income"
            data-help="Normalized monthly take-home income used for solvency planning, alongside actual cash received in the active month."
            className="rounded-lg bg-slate-50 p-3"
          >
            <p className="text-xs text-slate-500">Monthly Net Income</p>
            <p className="mt-1 font-mono text-base font-bold text-slate-900">
              {formatCurrency(
                solvency?.monthly_net_income ?? cashFlow?.normalized_monthly_net_income ?? "0.00",
                currency,
              )}
            </p>
            <p className="text-[11px] text-slate-500">
              Actual: {formatCurrency(cashFlow?.actual_monthly_income ?? "0.00", currency)}
            </p>
          </div>
          <div
            data-help-title="Fixed Essentials / Variable"
            data-help="Planned monthly Fixed Essential obligations (rent, utilities, transit) and planned Variable living expenses from your Spending Plan."
            className="rounded-lg bg-slate-50 p-3"
          >
            <p className="text-xs text-slate-500">Fixed Essentials / Variable</p>
            <p className="mt-1 font-mono text-base font-bold text-slate-900">
              {formatCurrency(solvency?.fixed_essentials ?? "0.00", currency)}
            </p>
            <p className="text-[11px] text-slate-500">
              Variable planned: {formatCurrency(plan?.variable_total ?? "0.00", currency)}
            </p>
          </div>
          <div
            data-help-title="Net Margin (Before Debt)"
            data-help="Monthly Net Income minus Fixed Essentials. Shows how much cash flow exists before debt payments, plus the cushion remaining after planned debt payments."
            className="rounded-lg bg-slate-50 p-3"
          >
            <p className="text-xs text-slate-500">Net Margin (Before Debt)</p>
            <p className="mt-1 font-mono text-base font-bold text-emerald-700">
              {formatCurrency(solvency?.net_monthly_margin ?? "0.00", currency)}
            </p>
            <p className="text-[11px] text-slate-500">
              After planned debt: {formatCurrency(marginAfterDebt.toFixed(2), currency)}
            </p>
          </div>
          <div
            data-help-title="Debt-to-Income (DTI)"
            data-help="Combined minimum monthly debt payments divided by Monthly Net Income, alongside estimated monthly interest accruing across active debts."
            className="rounded-lg bg-slate-50 p-3"
          >
            <p className="text-xs text-slate-500">Debt-to-Income (Min)</p>
            <p className="mt-1 font-mono text-base font-bold text-slate-900">
              {Number(solvency?.debt_to_income_ratio ?? 0).toFixed(1)}%
            </p>
            <p className="text-[11px] text-slate-500">
              Est. interest: {formatCurrency(totalEstMonthlyInterest.toFixed(2), currency)}/mo
            </p>
          </div>
        </div>

        {/* PRG Reserve, Net Worth & Recovery Readiness Row */}
        <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
          <div
            data-help-title="Prudent Reserve & Savings"
            data-help="Total savings balance and progress toward your Prudent Reserve goal—a key buffer discussed in PRG meetings."
            className="rounded-lg bg-slate-50 p-3 text-xs"
          >
            <p className="font-semibold text-slate-900">Prudent Reserve &amp; Savings</p>
            <p className="mt-1 text-slate-600">
              Total Savings:{" "}
              <strong className="font-mono text-slate-900">
                {formatCurrency(netWorth?.total_savings ?? "0.00", currency)}
              </strong>
              {prudentReserve &&
                ` • Reserve: ${prudentReserve.percent_funded}% (${formatCurrency(prudentReserve.current_amount, currency)} / ${formatCurrency(prudentReserve.target_amount, currency)})`}
            </p>
          </div>
          <div
            data-help-title="Net Worth Position"
            data-help="Combined savings and investments minus total active unsecured debt."
            className="rounded-lg bg-slate-50 p-3 text-xs"
          >
            <p className="font-semibold text-slate-900">Net Worth Position</p>
            <p className="mt-1 text-slate-600">
              Assets:{" "}
              <strong className="font-mono text-slate-900">
                {formatCurrency(netWorth?.total_assets ?? "0.00", currency)}
              </strong>{" "}
              − Debt:{" "}
              <strong className="font-mono text-red-700">
                {formatCurrency(netWorth?.total_unsecured_debt ?? solvency?.total_debt_balance ?? "0.00", currency)}
              </strong>{" "}
              ={" "}
              <strong className="font-mono text-slate-900">
                {formatCurrency(netWorth?.net_worth ?? "0.00", currency)}
              </strong>
            </p>
          </div>
          <div
            data-help-title="Recovery & Abstinence"
            data-help="Zero-debting streak length and 30-day behavioral trigger count for PRG accountability."
            className="rounded-lg bg-slate-50 p-3 text-xs"
          >
            <p className="font-semibold text-slate-900">Recovery &amp; Abstinence</p>
            <p className="mt-1 text-slate-600">
              Streak: <strong>{streaks?.current_streak_days ?? 0} days</strong> (best{" "}
              {streaks?.longest_streak_days ?? 0}) • Triggers (30d):{" "}
              <strong>{triggerSummary?.total_triggers ?? 0}</strong>
            </p>
          </div>
        </div>

        {/* Full Unsecured Debt Portfolio Table (Always Visible for PRG Review) */}
        <div className="border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Active Unsecured Debt Portfolio ({activeDebts.length})
            </h3>
            <span className="text-xs text-slate-600">
              Total:{" "}
              <strong className="font-mono text-slate-900">
                {formatCurrency(solvency?.total_debt_balance ?? "0.00", currency)}
              </strong>{" "}
              • Min:{" "}
              <strong className="font-mono">
                {formatCurrency(solvency?.total_min_debt_payments ?? "0.00", currency)}
              </strong>{" "}
              • Planned:{" "}
              <strong className="font-mono">
                {formatCurrency(solvency?.total_planned_debt_payments ?? "0.00", currency)}
              </strong>
            </span>
          </div>

          {activeDebts.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">
              No active unsecured debts recorded. Add or update accounts on the{" "}
              <strong>Debts &amp; Cards</strong> page.
            </p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Creditor</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3 text-right">Balance</th>
                    <th className="py-2 pr-3 text-right">APR</th>
                    <th className="py-2 pr-3 text-right">Est. Int/Mo</th>
                    <th className="py-2 pr-3 text-right">Min</th>
                    <th className="py-2 text-right">Planned</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeDebts.map((debt) => {
                    const estInt = (Number(debt.balance) * Number(debt.apr)) / 100 / 12;
                    const belowMin = Number(debt.planned_payment) < Number(debt.min_payment);
                    return (
                      <tr key={debt.id}>
                        <td className="py-2 pr-3 font-medium text-slate-900">
                          {debt.creditor_name}
                          {belowMin && (
                            <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">
                              below min
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-slate-600">
                          {debt.debt_type.replaceAll("_", " ")}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono">
                          {formatCurrency(debt.balance, currency)}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono">{debt.apr}%</td>
                        <td className="py-2 pr-3 text-right font-mono text-slate-600">
                          {formatCurrency(estInt.toFixed(2), currency)}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono">
                          {formatCurrency(debt.min_payment, currency)}
                        </td>
                        <td className="py-2 text-right font-mono font-semibold">
                          {formatCurrency(debt.planned_payment, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {prg && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Generated PRG Markdown Summary
              </span>
              <button
                type="button"
                onClick={() => void handleCopyMarkdown()}
                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {copied ? "Copied!" : "Copy Markdown"}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-slate-950 p-4 text-xs text-slate-100">
              {prg.markdown}
            </pre>
          </div>
        )}
      </CollapsibleCard>

      {/* Payoff Curve Graph */}
      <div
        data-help-title="Multi-Debt Rollover Payoff Trajectory"
        data-help="Visualizes your remaining debt balance each month as paid-off accounts automatically roll their payment into the next target account."
      >
        <LineChartCard
          title="Multi-Debt Rollover Payoff Trajectory"
          subtitle={
            amortization
              ? `${amortization.strategy} • Debt-free ${amortization.debt_free_date} (${amortization.months_to_payoff} mo)`
              : undefined
          }
          currency={currency}
          primaryLabel="Remaining Portfolio Balance"
          points={payoffPoints}
          emptyMessage="Run a rollover simulation below."
        />
      </div>

      {/* PRG Planning Tools (Zero Duplicate Entry Forms!) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <CollapsibleCard
          cardId="prg-rollover-simulator"
          headingAs="h3"
          title="Multi-Debt Rollover Simulator"
          dataHelpTitle="Multi-Debt Rollover Simulator"
          dataHelp="Avalanche targets the highest APR first to minimize total interest; Snowball targets the lowest balance first for quick wins. Optional Monthly Pool overrides your combined planned payments."
        >
          <form onSubmit={(e) => void handleRollover(e)} className="space-y-3">
          <div className="space-y-2">
            <select
              aria-label="Rollover Strategy"
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as RolloverStrategy)}
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="avalanche">Avalanche (Highest APR First)</option>
              <option value="snowball">Snowball (Lowest Balance First)</option>
              <option value="custom">Custom Order</option>
            </select>
            <input
              aria-label="Monthly Debt Budget Override"
              type="number"
              step="any"
              min="0.01"
              placeholder={`Optional Monthly Pool (${currency})`}
              value={monthlyBudget}
              onChange={(e) => setMonthlyBudget(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={!isAuthenticated || activeDebts.length === 0}
            className="w-full rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            Run Rollover Simulation
          </button>

          {amortization && (
            <div className="rounded-lg bg-slate-50 p-3 text-xs">
              <p className="font-semibold text-slate-900">
                Debt-Free: {amortization.debt_free_date} ({amortization.months_to_payoff} mo)
              </p>
              <p className="mt-1 text-slate-600">
                Pool: {formatCurrency(amortization.monthly_budget, currency)} • Total Int:{" "}
                {formatCurrency(amortization.total_interest, currency)}
              </p>
              {(amortization.debt_milestones ?? []).length > 0 && (
                <ul className="mt-2 space-y-1 text-slate-700">
                  {amortization.debt_milestones?.map((m) => (
                    <li key={m.debt_id} className="flex justify-between gap-2">
                      <span className="truncate">{m.creditor_name}</span>
                      <span className="shrink-0 font-mono">{m.payoff_date}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </form>
        </CollapsibleCard>

        <CollapsibleCard
          cardId="prg-target-date-solver"
          headingAs="h3"
          title="Target Debt-Free Date Solver"
          dataHelpTitle="Target Debt-Free Date Solver"
          dataHelp="Calculates the exact monthly debt payment needed to pay off all active unsecured debts by your chosen target date and checks whether it fits within your solvency margin."
        >
          <form onSubmit={(e) => void handleTargetSolve(e)} className="space-y-3">
          <input
            aria-label="Target Debt-Free Date"
            type="date"
            min={minDate}
            max={maxDate}
            required
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={!isAuthenticated || activeDebts.length === 0}
            className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Solve Required Payment
          </button>
          {targetSolution && (
            <div
              className={`rounded-lg border p-3 text-xs ${
                targetSolution.is_feasible === false
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-emerald-200 bg-emerald-50 text-emerald-900"
              }`}
            >
              <p className="font-semibold">
                Need: {formatCurrency(targetSolution.required_monthly_payment, currency)}/mo (
                {targetSolution.target_months} mo)
              </p>
              <p className="mt-1">
                Interest: {formatCurrency(targetSolution.projected_total_interest, currency)}
                {targetSolution.is_feasible !== null &&
                  ` • ${targetSolution.is_feasible ? "Feasible within solvency margin" : `Shortfall: ${formatCurrency(targetSolution.shortfall_to_goal ?? "0.00", currency)}`}`}
              </p>
            </div>
          )}
        </form>
        </CollapsibleCard>

        <CollapsibleCard
          cardId="prg-what-if-simulator"
          headingAs="h3"
          title="What-If Delta Simulator"
          dataHelpTitle="What-If Delta Simulator"
          dataHelp="Model how adding extra monthly payment (+ΔPMT) accelerates your debt-free date and saves interest, or how a hypothetical new debt charge (+ΔP) delays payoff."
        >
          <form onSubmit={(e) => void handleWhatIf(e)} className="space-y-3">
          <div className="space-y-2">
            <input
              aria-label="Extra Monthly Payment Delta"
              type="number"
              step="any"
              placeholder={`Extra Monthly Pmt (${currency})`}
              value={deltaPmt}
              onChange={(e) => setDeltaPmt(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              aria-label="Hypothetical New Charge"
              type="number"
              step="any"
              min="0"
              placeholder={`Hypothetical New Charge (${currency})`}
              value={deltaCharge}
              onChange={(e) => setDeltaCharge(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={!isAuthenticated || activeDebts.length === 0}
            className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Simulate What-If Impact
          </button>
          {whatIfResult && (
            <div className="rounded-lg bg-slate-50 p-3 text-xs">
              <p className="font-semibold text-slate-900">
                Timeline: {whatIfResult.baseline_months} mo → {whatIfResult.adjusted_months} mo (
                {whatIfResult.months_delta > 0
                  ? `+${whatIfResult.months_delta}`
                  : whatIfResult.months_delta}{" "}
                mo)
              </p>
              <p className="mt-1 text-slate-600">
                Interest Δ: {formatCurrency(whatIfResult.lifetime_interest_delta, currency)} • New
                date: {whatIfResult.adjusted_debt_free_date}
              </p>
            </div>
          )}
        </form>
        </CollapsibleCard>
      </div>
    </div>
  );
}
