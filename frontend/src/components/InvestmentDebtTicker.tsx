"use client";
/**
 * Purpose: Display an itemized live ticker of investments and active debts on the Overview page with hourly earnings/costs and 1-second extended-decimal counters.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/InvestmentDebtTicker.test.tsx
 * Invariants: Pure client display estimation; never mutates stored ledger balances; dynamically extends decimals so every non-zero rate visibly ticks each second.
 */

import { useEffect, useMemo, useState } from "react";
import type { DebtRead, InvestmentHoldingRead } from "../types/api";
import { CollapsibleCard } from "./CollapsibleCard";

const DAYS_PER_YEAR = 365;
const HOURS_PER_YEAR = 8760; // 365 * 24
const SECONDS_PER_YEAR = 31_536_000; // 365 * 24 * 3600

export interface InvestmentDebtTickerProps {
  currency: string;
  investments: InvestmentHoldingRead[];
  debts: DebtRead[];
  onNavigateTab: (
    tab:
      | "income"
      | "spending"
      | "accounts"
      | "debts"
      | "pressure-relief"
      | "wealth"
      | "recovery"
      | "sponsor",
  ) => void;
}

/**
 * Compute estimated daily earnings or interest cost from principal and annual percentage rate.
 */
export function computeDailyRate(principal: number, annualPct: number): number {
  if (!Number.isFinite(principal) || !Number.isFinite(annualPct)) return 0;
  return (principal * (annualPct / 100)) / DAYS_PER_YEAR;
}

/**
 * Compute estimated hourly earnings or interest cost from principal and annual percentage rate.
 */
export function computeHourlyRate(principal: number, annualPct: number): number {
  if (!Number.isFinite(principal) || !Number.isFinite(annualPct)) return 0;
  return (principal * (annualPct / 100)) / HOURS_PER_YEAR;
}

/**
 * Compute estimated per-second earnings or interest cost from principal and annual percentage rate.
 */
export function computePerSecondRate(principal: number, annualPct: number): number {
  if (!Number.isFinite(principal) || !Number.isFinite(annualPct)) return 0;
  return (principal * (annualPct / 100)) / SECONDS_PER_YEAR;
}

/**
 * Choose enough decimal places (6 to 10) so a non-zero per-second rate increments visibly every second.
 */
export function tickerDecimalPlaces(perSecond: number): number {
  const abs = Math.abs(perSecond);
  if (!Number.isFinite(abs) || abs === 0) return 6;
  const needed = Math.ceil(-Math.log10(abs)) + 1;
  return Math.min(10, Math.max(6, needed));
}

/**
 * Choose decimal places (4 to 6) for hourly rate figures so small positions remain readable.
 */
function hourlyDecimalPlaces(perHour: number): number {
  const abs = Math.abs(perHour);
  if (!Number.isFinite(abs) || abs === 0) return 4;
  const needed = Math.ceil(-Math.log10(abs)) + 1;
  return Math.min(6, Math.max(4, needed));
}

/**
 * Choose decimal places (2 for >= $0.01/day, up to 4 for tiny positions) for daily rate figures.
 */
function dailyDecimalPlaces(perDay: number): number {
  const abs = Math.abs(perDay);
  if (!Number.isFinite(abs) || abs === 0 || abs >= 0.01) return 2;
  return 4;
}

/**
 * Format an unsigned currency magnitude with explicit extended decimal places.
 */
export function formatHighPrecisionCurrency(
  amount: number,
  currency: string,
  decimals: number,
): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const safeDecimals = Math.min(10, Math.max(2, Math.trunc(decimals)));
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: safeDecimals,
      maximumFractionDigits: safeDecimals,
    }).format(safe);
  } catch {
    return `${currency} ${safe.toFixed(safeDecimals)}`;
  }
}

function formatSignedCurrency(
  amount: number,
  currency: string,
  decimals: number,
  forceSign?: "+" | "-",
): string {
  const absFormatted = formatHighPrecisionCurrency(Math.abs(amount), currency, decimals);
  if (forceSign) return `${forceSign}${absFormatted}`;
  if (amount > 0) return `+${absFormatted}`;
  if (amount < 0) return `-${absFormatted}`;
  return absFormatted;
}

function secondsSinceLocalMidnight(): number {
  const now = new Date();
  return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
}

export function InvestmentDebtTicker({
  currency,
  investments,
  debts,
  onNavigateTab,
}: InvestmentDebtTickerProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
  const [midnightBaseSeconds] = useState<number>(() => secondsSinceLocalMidnight());

  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [paused]);

  const activeDebts = useMemo(
    () => debts.filter((d) => d.status === "active"),
    [debts],
  );

  const investmentRows = useMemo(() => {
    return investments
      .map((inv) => {
        const value = Number(inv.current_value) || 0;
        const annualPct = Number(inv.expected_annual_return_pct) || 0;
        const perDay = computeDailyRate(value, annualPct);
        const perHour = computeHourlyRate(value, annualPct);
        const perSecond = computePerSecondRate(value, annualPct);
        return {
          inv,
          value,
          annualPct,
          perDay,
          perHour,
          perSecond,
          decimals: tickerDecimalPlaces(perSecond),
          hourlyDecimals: hourlyDecimalPlaces(perHour),
          dailyDecimals: dailyDecimalPlaces(perDay),
        };
      })
      .sort((a, b) => b.perHour - a.perHour);
  }, [investments]);

  const debtRows = useMemo(() => {
    return activeDebts
      .map((debt) => {
        const balance = Number(debt.balance) || 0;
        const apr = Number(debt.apr) || 0;
        const perDay = computeDailyRate(balance, apr);
        const perHour = computeHourlyRate(balance, apr);
        const perSecond = computePerSecondRate(balance, apr);
        return {
          debt,
          balance,
          apr,
          perDay,
          perHour,
          perSecond,
          decimals: tickerDecimalPlaces(perSecond),
          hourlyDecimals: hourlyDecimalPlaces(perHour),
          dailyDecimals: dailyDecimalPlaces(perDay),
        };
      })
      .sort((a, b) => b.perHour - a.perHour);
  }, [activeDebts]);

  const totals = useMemo(() => {
    const invTotalValue = investmentRows.reduce((s, r) => s + r.value, 0);
    const invPerDay = investmentRows.reduce((s, r) => s + r.perDay, 0);
    const invPerHour = investmentRows.reduce((s, r) => s + r.perHour, 0);
    const invPerSecond = investmentRows.reduce((s, r) => s + r.perSecond, 0);

    const debtTotalBalance = debtRows.reduce((s, r) => s + r.balance, 0);
    const debtPerDay = debtRows.reduce((s, r) => s + r.perDay, 0);
    const debtPerHour = debtRows.reduce((s, r) => s + r.perHour, 0);
    const debtPerSecond = debtRows.reduce((s, r) => s + r.perSecond, 0);

    const netPerDay = invPerDay - debtPerDay;
    const netPerHour = invPerHour - debtPerHour;
    const netPerSecond = invPerSecond - debtPerSecond;

    return {
      invTotalValue,
      invPerDay,
      invPerHour,
      invPerSecond,
      invDecimals: tickerDecimalPlaces(invPerSecond),
      invHourlyDecimals: hourlyDecimalPlaces(invPerHour),
      invDailyDecimals: dailyDecimalPlaces(invPerDay),
      debtTotalBalance,
      debtPerDay,
      debtPerHour,
      debtPerSecond,
      debtDecimals: tickerDecimalPlaces(debtPerSecond),
      debtHourlyDecimals: hourlyDecimalPlaces(debtPerHour),
      debtDailyDecimals: dailyDecimalPlaces(debtPerDay),
      netPerDay,
      netPerHour,
      netPerSecond,
      netDecimals: tickerDecimalPlaces(netPerSecond),
      netHourlyDecimals: hourlyDecimalPlaces(netPerHour),
      netDailyDecimals: dailyDecimalPlaces(netPerDay),
    };
  }, [investmentRows, debtRows]);

  const todaySeconds = midnightBaseSeconds + elapsedSeconds;
  const invLiveTotal = totals.invTotalValue + totals.invPerSecond * elapsedSeconds;
  const invTodayAccrued = totals.invPerSecond * todaySeconds;
  const debtLiveTotal = totals.debtTotalBalance + totals.debtPerSecond * elapsedSeconds;
  const debtTodayAccrued = totals.debtPerSecond * todaySeconds;
  const netTodayAccrued = totals.netPerSecond * todaySeconds;

  return (
    <CollapsibleCard
      cardId="overview-live-ticker"
      dataComponent="investment-debt-ticker"
      dataHelpTitle="Live Investments & Debts Ticker"
      dataHelp="Shows each investment holding and active debt with its estimated hourly earnings or interest cost. Values tick every second with extended decimal precision so you can watch growth and interest accrue in real time."
      className="sm:p-6"
      bodyClassName="space-y-4"
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          <span>Live Investments &amp; Debts Ticker</span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              paused
                ? "bg-amber-50 text-amber-700"
                : "bg-emerald-50 text-emerald-700"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                paused ? "bg-amber-500" : "animate-pulse bg-emerald-500"
              }`}
            />
            {paused ? "Paused" : "Live · 1s"}
          </span>
        </span>
      }
      subtitle="Estimated hourly return vs. interest cost with extended decimals ticking every second."
      headerActions={
        <button
          type="button"
          onClick={() => setPaused((prev) => !prev)}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          {paused ? "Resume Ticker" : "Pause Ticker"}
        </button>
      }
    >

      {/* Top 3 Live Summary Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-lg border border-slate-200 border-l-4 border-l-emerald-500 bg-slate-50 p-3.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600">
            <span>Investments Making</span>
            <span className="font-mono font-semibold text-emerald-700" data-testid="total-inv-hourly">
              {formatSignedCurrency(
                totals.invPerHour,
                currency,
                totals.invHourlyDecimals,
                totals.invPerHour >= 0 ? "+" : "-",
              )}
              /hr
            </span>
          </div>
          <p
            data-testid="total-inv-live"
            className="mt-1.5 font-mono text-lg font-bold tabular-nums text-slate-900"
          >
            {formatHighPrecisionCurrency(invLiveTotal, currency, totals.invDecimals)}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-emerald-700">
            <span data-testid="total-inv-daily" className="font-semibold">
              {formatSignedCurrency(
                totals.invPerDay,
                currency,
                totals.invDailyDecimals,
                totals.invPerDay >= 0 ? "+" : "-",
              )}
              /day
            </span>
            <span className="text-slate-500">
              Today:{" "}
              <span className="text-emerald-700">
                {formatSignedCurrency(
                  invTodayAccrued,
                  currency,
                  totals.invDecimals,
                  invTodayAccrued >= 0 ? "+" : "-",
                )}
              </span>
            </span>
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 border-l-4 border-l-red-500 bg-slate-50 p-3.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-600">
            <span>Debts Costing</span>
            <span className="font-mono font-semibold text-red-700" data-testid="total-debt-hourly">
              {formatSignedCurrency(
                totals.debtPerHour,
                currency,
                totals.debtHourlyDecimals,
                "-",
              )}
              /hr
            </span>
          </div>
          <p
            data-testid="total-debt-live"
            className="mt-1.5 font-mono text-lg font-bold tabular-nums text-slate-900"
          >
            {formatHighPrecisionCurrency(debtLiveTotal, currency, totals.debtDecimals)}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-red-700">
            <span data-testid="total-debt-daily" className="font-semibold">
              {formatSignedCurrency(
                totals.debtPerDay,
                currency,
                totals.debtDailyDecimals,
                "-",
              )}
              /day
            </span>
            <span className="text-slate-500">
              Today:{" "}
              <span className="text-red-700">
                {formatSignedCurrency(
                  debtTodayAccrued,
                  currency,
                  totals.debtDecimals,
                  "-",
                )}
              </span>
            </span>
          </p>
        </div>

        <div
          style={{ borderLeftColor: "var(--accent)" }}
          className="rounded-lg border border-slate-200 border-l-4 bg-slate-50 p-3.5"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-600">
            <span>Net Passive Rate</span>
            <span
              className={`font-mono font-semibold ${
                totals.netPerHour >= 0 ? "text-emerald-700" : "text-amber-700"
              }`}
              data-testid="net-hourly"
            >
              {formatSignedCurrency(totals.netPerHour, currency, totals.netHourlyDecimals)}/hr
            </span>
          </div>
          <p
            data-testid="net-today-live"
            className="mt-1.5 font-mono text-lg font-bold tabular-nums text-slate-900"
          >
            {formatSignedCurrency(netTodayAccrued, currency, totals.netDecimals)}
          </p>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
            Est. per day:{" "}
            <span
              className={`font-semibold ${
                totals.netPerHour >= 0 ? "text-emerald-700" : "text-amber-700"
              }`}
            >
              {formatSignedCurrency(totals.netPerDay, currency, totals.netDailyDecimals)}/day
            </span>
          </p>
        </div>
      </div>

      {/* Itemized Side-by-Side Breakdown */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Itemized Investments */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Investments ({investmentRows.length})
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab("wealth")}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {investmentRows.length === 0 ? "Add Investments" : "Manage"}
            </button>
          </div>

          {investmentRows.length === 0 ? (
            <p className="text-xs text-slate-500">
              No investment holdings recorded yet. Add holdings in the Wealth tab to track live hourly growth.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {investmentRows.map(
                ({
                  inv,
                  annualPct,
                  perDay,
                  perHour,
                  perSecond,
                  decimals,
                  hourlyDecimals,
                  dailyDecimals,
                }) => {
                  const rowCurrency = inv.currency || currency;
                  const liveVal = (Number(inv.current_value) || 0) + perSecond * elapsedSeconds;
                  const rowToday = perSecond * todaySeconds;
                  return (
                    <li
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {inv.ticker_or_label || inv.account_name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {inv.account_name} · {inv.asset_class.replaceAll("_", " ")} ·{" "}
                          {annualPct.toFixed(2)}%/yr
                        </p>
                      </div>

                      <div className="text-right">
                        <p
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            perHour >= 0 ? "text-emerald-700" : "text-red-700"
                          }`}
                        >
                          <span data-testid={`inv-hourly-${inv.id}`}>
                            {formatSignedCurrency(
                              perHour,
                              rowCurrency,
                              hourlyDecimals,
                              perHour >= 0 ? "+" : "-",
                            )}
                            /hr
                          </span>
                          <span className="mx-1 text-slate-500">·</span>
                          <span data-testid={`inv-daily-${inv.id}`}>
                            {formatSignedCurrency(
                              perDay,
                              rowCurrency,
                              dailyDecimals,
                              perDay >= 0 ? "+" : "-",
                            )}
                            /day
                          </span>
                        </p>
                        <p
                          data-testid={`inv-live-${inv.id}`}
                          className="font-mono text-sm font-bold tabular-nums text-slate-900"
                        >
                          {formatHighPrecisionCurrency(liveVal, rowCurrency, decimals)}
                        </p>
                        <p className="font-mono text-[10px] tabular-nums text-emerald-700">
                          Today:{" "}
                          {formatSignedCurrency(
                            rowToday,
                            rowCurrency,
                            decimals,
                            rowToday >= 0 ? "+" : "-",
                          )}
                        </p>
                      </div>
                    </li>
                  );
                },
              )}
            </ul>
          )}
        </div>

        {/* Itemized Active Debts */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Active Debts ({debtRows.length})
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab("debts")}
              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {debtRows.length === 0 ? "Add Debts" : "Manage"}
            </button>
          </div>

          {debtRows.length === 0 ? (
            <p className="text-xs text-slate-500">
              No active debts right now — $0.00/hr in interest charges!
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {debtRows.map(
                ({
                  debt,
                  apr,
                  perDay,
                  perHour,
                  perSecond,
                  decimals,
                  hourlyDecimals,
                  dailyDecimals,
                }) => {
                  const liveBalance = (Number(debt.balance) || 0) + perSecond * elapsedSeconds;
                  const rowToday = perSecond * todaySeconds;
                  return (
                    <li
                      key={debt.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {debt.creditor_name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {debt.debt_type.replaceAll("_", " ")} · {apr.toFixed(2)}% APR
                        </p>
                      </div>

                      <div className="text-right">
                        <p className="font-mono text-xs font-semibold tabular-nums text-red-700">
                          <span data-testid={`debt-hourly-${debt.id}`}>
                            {formatSignedCurrency(perHour, currency, hourlyDecimals, "-")}/hr
                          </span>
                          <span className="mx-1 text-slate-500">·</span>
                          <span data-testid={`debt-daily-${debt.id}`}>
                            {formatSignedCurrency(perDay, currency, dailyDecimals, "-")}/day
                          </span>
                        </p>
                        <p
                          data-testid={`debt-live-${debt.id}`}
                          className="font-mono text-sm font-bold tabular-nums text-slate-900"
                        >
                          {formatHighPrecisionCurrency(liveBalance, currency, decimals)}
                        </p>
                        <p className="font-mono text-[10px] tabular-nums text-red-700">
                          Today: {formatSignedCurrency(rowToday, currency, decimals, "-")}
                        </p>
                      </div>
                    </li>
                  );
                },
              )}
            </ul>
          )}
        </div>
      </div>
    </CollapsibleCard>
  );
}
