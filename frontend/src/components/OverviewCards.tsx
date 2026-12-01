"use client";
/**
 * Purpose: Render concise non-collapsible top-level KPI summary cards with contextual hover help for cash flow, net worth, debt payoff, and streaks.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/OverviewCards.test.tsx
 * Invariants: Pure presentational component driven strictly by props; KPIs are always visible (never collapsed).
 */

import { formatCurrency } from "../lib/format";

export interface OverviewCardsProps {
  currency?: string;
  monthYear?: string;
  normalizedMonthlyIncome: string;
  actualMonthlyIncome?: string;
  netMonthlyCashFlow: string;
  netWorth: string;
  currentStreakDays: number;
  debtFreeDate?: string | null;
}

export function OverviewCards({
  currency = "CAD",
  monthYear,
  normalizedMonthlyIncome,
  actualMonthlyIncome,
  netMonthlyCashFlow,
  netWorth,
  currentStreakDays,
  debtFreeDate = null,
}: OverviewCardsProps) {
  const cards = [
    {
      label: monthYear ? `Monthly Net (${monthYear})` : "Normalized Monthly Net",
      value: formatCurrency(normalizedMonthlyIncome, currency),
      detail:
        actualMonthlyIncome !== undefined
          ? `Actual: ${formatCurrency(actualMonthlyIncome, currency)}`
          : formatCurrency(netMonthlyCashFlow, currency),
      helpTitle: "Normalized vs Actual Income",
      help: "Normalized converts fluctuating paychecks or gig jobs into a steady monthly baseline (e.g., biweekly average × 26 ÷ 12) for budgeting. Actual is strictly the cash received inside the selected month.",
    },
    {
      label: "Net Worth",
      value: formatCurrency(netWorth, currency),
      detail: null,
      helpTitle: "Unified Net Worth",
      help: "Calculated as Total Savings + Total Investments minus Total Active Unsecured Debt.",
    },
    {
      label: "Debt-Free Date",
      value: debtFreeDate ?? "No active debts",
      detail: null,
      helpTitle: "Debt-Free Projection",
      help: "Estimated payoff date using multi-debt rollover (Avalanche: highest APR first) based on your current planned monthly payments.",
    },
    {
      label: "Zero-Debting Streak",
      value: `${currentStreakDays} ${currentStreakDays === 1 ? "day" : "days"}`,
      detail: null,
      helpTitle: "Zero-Debting Streak",
      help: "Consecutive days you have checked in without incurring new unsecured debt, calculated in your configured timezone.",
    },
  ];

  return (
    <section
      data-component="overview-cards"
      className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
    >
      {cards.map((card) => (
        <article
          key={card.label}
          data-help-title={card.helpTitle}
          data-help={card.help}
          className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-4"
        >
          <p className="text-xs font-medium text-slate-500">{card.label}</p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 sm:text-2xl">{card.value}</p>
          {card.detail && <p className="mt-1 text-xs text-slate-500">{card.detail}</p>}
        </article>
      ))}
    </section>
  );
}
