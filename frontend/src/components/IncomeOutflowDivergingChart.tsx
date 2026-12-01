"use client";
/**
 * Purpose: Render a center-split diverging horizontal bar chart comparing Income (left) against Outflow (right) with bottom totals and surplus/shortfall.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/IncomeOutflowDivergingChart.test.tsx
 * Invariants: Pure presentational component driven solely by props; left and right bars share one proportional scale from the center axis.
 */

import { useMemo, useState } from "react";
import { formatCurrency } from "../lib/format";
import type { MonthlyCashFlowSummary, SpendingPlanRead, TransactionRead } from "../types/api";
import { CollapsibleCard } from "./CollapsibleCard";

export interface IncomeOutflowDivergingChartProps {
  currency: string;
  monthYear: string;
  cashFlow: MonthlyCashFlowSummary | null;
  plan: SpendingPlanRead | null;
  transactions: TransactionRead[];
  title?: string;
}

interface DivergingRow {
  label: string;
  value: number;
  sublabel?: string;
}

type ComparisonMode = "actual" | "planned";

export function IncomeOutflowDivergingChart({
  currency,
  monthYear,
  cashFlow,
  plan,
  transactions,
  title,
}: IncomeOutflowDivergingChartProps) {
  const hasActuals =
    Number(cashFlow?.actual_monthly_income ?? 0) > 0 || transactions.length > 0;
  const [mode, setMode] = useState<ComparisonMode>(hasActuals ? "actual" : "planned");

  const { incomeRows, outflowRows, totalIncome, totalOutflow } = useMemo(() => {
    const streams = cashFlow?.streams ?? [];
    const activeCats = (plan?.categories ?? []).filter((c) => !c.is_archived);
    const catTypeById = new Map(activeCats.map((c) => [c.id, c.type]));
    const catTypeByName = new Map(
      activeCats.map((c) => [c.name.trim().toLowerCase(), c.type]),
    );

    let incRows: DivergingRow[] = [];
    let outRows: DivergingRow[] = [];
    let incTotal = 0;
    let outTotal = 0;

    if (mode === "actual") {
      incRows = streams
        .map((s) => ({
          label: s.name,
          value: Number(s.actual_month_total) || 0,
          sublabel: s.pay_structure.replaceAll("_", " "),
        }))
        .filter((r) => r.value > 0);
      incTotal = Number(cashFlow?.actual_monthly_income ?? 0);
      if (incRows.length === 0 && incTotal > 0) {
        incRows = [{ label: `Actual Income (${monthYear})`, value: incTotal }];
      } else if (incRows.length === 0 && Number(cashFlow?.normalized_monthly_net_income ?? 0) > 0) {
        incTotal = Number(cashFlow?.normalized_monthly_net_income ?? 0);
        incRows = [
          {
            label: "Normalized Baseline",
            value: incTotal,
            sublabel: "no deposits logged yet",
          },
        ];
      }

      const buckets = {
        fixed_essential: 0,
        variable: 0,
        debt_payment: 0,
        savings: 0,
        other: 0,
      };
      for (const tx of transactions) {
        const amt = Number(tx.amount) || 0;
        if (amt <= 0) continue;
        if (tx.transaction_kind === "debt_payment" || tx.notes.startsWith("debt_id:")) {
          buckets.debt_payment += amt;
          continue;
        }
        const byId = tx.category_id ? catTypeById.get(tx.category_id) : undefined;
        const byName =
          !byId && tx.category_name
            ? catTypeByName.get(tx.category_name.trim().toLowerCase())
            : undefined;
        const resolved = byId ?? byName;
        if (resolved === "fixed_essential") {
          buckets.fixed_essential += amt;
        } else if (resolved === "variable") {
          buckets.variable += amt;
        } else if (resolved === "debt_payment") {
          buckets.debt_payment += amt;
        } else if (resolved === "savings") {
          buckets.savings += amt;
        } else {
          buckets.other += amt;
        }
      }
      outRows = [
        { label: "Fixed Essentials", value: buckets.fixed_essential },
        { label: "Variable Living", value: buckets.variable },
        { label: "Debt Payments", value: buckets.debt_payment },
        { label: "Savings & Recovery", value: buckets.savings },
        { label: "Other / Uncategorized", value: buckets.other },
      ].filter((r) => r.value > 0);
      outTotal = transactions.reduce((acc, tx) => acc + (Number(tx.amount) || 0), 0);
    } else {
      incRows = streams
        .map((s) => ({
          label: s.name,
          value: Number(s.normalized_monthly_net) || 0,
          sublabel: s.projection_mode.replaceAll("_", " "),
        }))
        .filter((r) => r.value > 0);
      incTotal =
        Number(plan?.effective_monthly_income ?? 0) ||
        Number(cashFlow?.normalized_monthly_net_income ?? 0);
      if (incRows.length === 0 && incTotal > 0) {
        incRows = [{ label: "Effective Monthly Income", value: incTotal }];
      }

      outRows = [
        { label: "Fixed Essentials", value: Number(plan?.fixed_essentials_total ?? 0) },
        { label: "Variable Living", value: Number(plan?.variable_total ?? 0) },
        { label: "Debt Payments", value: Number(plan?.debt_payment_total ?? 0) },
        { label: "Savings & Recovery", value: Number(plan?.savings_total ?? 0) },
      ].filter((r) => r.value > 0);
      outTotal = Number(plan?.total_planned_allocations ?? 0);
    }

    return {
      incomeRows: incRows,
      outflowRows: outRows,
      totalIncome: incTotal,
      totalOutflow: outTotal,
    };
  }, [cashFlow, plan, transactions, mode, monthYear]);

  const rowCount = Math.max(incomeRows.length, outflowRows.length);
  const maxItemVal = Math.max(
    ...incomeRows.map((r) => r.value),
    ...outflowRows.map((r) => r.value),
    1,
  );
  const maxTotalVal = Math.max(totalIncome, totalOutflow, 1);
  const netDelta = totalIncome - totalOutflow;
  const isSurplus = netDelta >= 0;

  return (
    <CollapsibleCard
      cardId="income-vs-outflow-diverging"
      dataComponent="income-outflow-diverging-chart"
      headingAs="h3"
      title={title ?? `Income vs Outflow Balance (${monthYear})`}
      dataHelpTitle="Income vs Outflow Balance"
      dataHelp="Compares your income streams (extending left from center) against your outflow breakdown (extending right from center), with combined totals and surplus or shortfall at the bottom."
      headerActions={
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs">
          <button
            type="button"
            onClick={() => setMode("actual")}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              mode === "actual"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Actual
          </button>
          <button
            type="button"
            onClick={() => setMode("planned")}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              mode === "planned"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Planned
          </button>
        </div>
      }
    >
      {/* Column headers */}
      <div className="mb-3 grid grid-cols-[1fr_2px_1fr] items-center gap-3 text-xs font-semibold uppercase tracking-wide">
        <div className="flex items-center justify-between text-emerald-700">
          <span>← Income</span>
          <span className="font-mono">{formatCurrency(totalIncome.toFixed(2), currency)}</span>
        </div>
        <div className="h-4 bg-slate-300" />
        <div className="flex items-center justify-between text-red-700">
          <span className="font-mono">{formatCurrency(totalOutflow.toFixed(2), currency)}</span>
          <span>Outflow →</span>
        </div>
      </div>

      {/* Diverging item rows */}
      {rowCount === 0 ? (
        <p className="py-4 text-center text-sm text-slate-500">
          Record income or outflow entries to compare them from the center baseline.
        </p>
      ) : (
        <div
          className="space-y-3"
          role="img"
          aria-label={`Income vs Outflow diverging chart for ${monthYear}`}
        >
          {Array.from({ length: rowCount }).map((_, idx) => {
            const left = incomeRows[idx];
            const right = outflowRows[idx];
            const leftPct = left ? Math.min(100, Math.max(4, (left.value / maxItemVal) * 100)) : 0;
            const rightPct = right
              ? Math.min(100, Math.max(4, (right.value / maxItemVal) * 100))
              : 0;

            return (
              <div
                key={`row-${idx}`}
                className="grid grid-cols-[1fr_2px_1fr] items-center gap-3"
              >
                {/* Left side: Income bar extending LEFT from center */}
                <div className="min-w-0 space-y-1">
                  {left ? (
                    <>
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="shrink-0 font-mono font-semibold text-emerald-700">
                          {formatCurrency(left.value.toFixed(2), currency)}
                        </span>
                        <span className="truncate text-right font-medium text-slate-800">
                          {left.label}
                        </span>
                      </div>
                      <div className="flex h-3.5 w-full justify-end overflow-hidden rounded-l-full bg-slate-100">
                        <div
                          className="h-full rounded-l-full bg-emerald-500 transition-all duration-300"
                          style={{ width: `${leftPct}%` }}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="h-7" />
                  )}
                </div>

                {/* Center vertical axis */}
                <div className="h-full min-h-[2rem] bg-slate-300" />

                {/* Right side: Outflow bar extending RIGHT from center */}
                <div className="min-w-0 space-y-1">
                  {right ? (
                    <>
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-slate-800">{right.label}</span>
                        <span className="shrink-0 font-mono font-semibold text-red-700">
                          {formatCurrency(right.value.toFixed(2), currency)}
                        </span>
                      </div>
                      <div className="flex h-3.5 w-full justify-start overflow-hidden rounded-r-full bg-slate-100">
                        <div
                          className="h-full rounded-r-full bg-red-500 transition-all duration-300"
                          style={{ width: `${rightPct}%` }}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="h-7" />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Bottom Total Diverging Bar + Surplus / Shortfall */}
      <div className="mt-5 border-t border-slate-200 pt-4">
        <div className="grid grid-cols-[1fr_2px_1fr] items-center gap-3">
          <div className="space-y-1">
            <div className="flex items-baseline justify-between text-xs font-semibold">
              <span className="font-mono text-sm text-emerald-700" data-testid="diverging-total-income">
                {formatCurrency(totalIncome.toFixed(2), currency)}
              </span>
              <span className="text-slate-700">Total Income</span>
            </div>
            <div className="flex h-4 w-full justify-end overflow-hidden rounded-l-full bg-slate-100">
              <div
                className="h-full rounded-l-full bg-emerald-600 transition-all duration-300"
                style={{
                  width: `${totalIncome > 0 ? Math.min(100, Math.max(4, (totalIncome / maxTotalVal) * 100)) : 0}%`,
                }}
              />
            </div>
          </div>

          <div className="h-10 bg-slate-400" />

          <div className="space-y-1">
            <div className="flex items-baseline justify-between text-xs font-semibold">
              <span className="text-slate-700">Total Outflow</span>
              <span className="font-mono text-sm text-red-700" data-testid="diverging-total-outflow">
                {formatCurrency(totalOutflow.toFixed(2), currency)}
              </span>
            </div>
            <div className="flex h-4 w-full justify-start overflow-hidden rounded-r-full bg-slate-100">
              <div
                className="h-full rounded-r-full bg-red-600 transition-all duration-300"
                style={{
                  width: `${totalOutflow > 0 ? Math.min(100, Math.max(4, (totalOutflow / maxTotalVal) * 100)) : 0}%`,
                }}
              />
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <span
            data-testid="diverging-net-badge"
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm font-bold ${
              isSurplus
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-800"
            }`}
          >
            <span>{isSurplus ? "Surplus" : "Shortfall"}:</span>
            <span className="font-mono">
              {isSurplus ? "+" : "-"}
              {formatCurrency(Math.abs(netDelta).toFixed(2), currency)}
            </span>
          </span>
        </div>
      </div>
    </CollapsibleCard>
  );
}
