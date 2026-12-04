"use client";
/**
 * Purpose: Interactive Overview analytics dashboard featuring diverging Income vs Outflow viz, past/future multi-metric graphs, month/range top categories, date-range financial reports, and HTML-to-PDF/Excel/TXT exports.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/OverviewDashboard.test.tsx
 * Invariants: Pure client presentation and async data/export callbacks; never exposes credentials; all figures formatted cleanly.
 */

import { useEffect, useMemo, useState } from "react";
import {
  buildExcelWorkbookXml,
  buildFinancialReportSheets,
  buildPdfDocument,
  buildTextReport,
  triggerDownload,
  type FinancialExportData,
  type ReportScope,
} from "../lib/exporters";
import { formatCurrency, getAllowedDateBounds } from "../lib/format";
import type {
  GigJobRead,
  MonthlySeriesResponse,
  PaycheckRead,
  PdfReportRequest,
  ReportKpiItem,
  TransactionRead,
} from "../types/api";
import { CollapsibleCard } from "./CollapsibleCard";
import { IncomeOutflowDivergingChart } from "./IncomeOutflowDivergingChart";
import { InvestmentDebtTicker } from "./InvestmentDebtTicker";
import { BarChartCard, MultiSeriesChartCard, type MultiSeriesItem } from "./ProgressCharts";

export interface RangeReportData {
  transactions: TransactionRead[];
  paychecks: PaycheckRead[];
  gigJobs: GigJobRead[];
}

export interface OverviewDashboardProps {
  data: FinancialExportData;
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
  onNotify?: (message: string) => void;
  onLoadMonthlySeries?: (
    startMonth: string,
    endMonth: string,
    anchorMonth: string,
  ) => Promise<MonthlySeriesResponse | null>;
  onLoadRangeTransactions?: (startDate: string, endDate: string) => Promise<TransactionRead[]>;
  onLoadRangeReportData?: (startDate: string, endDate: string) => Promise<RangeReportData | null>;
  onExportPdf?: (payload: PdfReportRequest, filename: string) => Promise<boolean>;
}

type ReportTabId = "categories" | "income" | "expenses" | "debts" | "savings" | "recovery";

const REPORT_TABS: Array<{ id: ReportTabId; label: string }> = [
  { id: "categories", label: "Categories" },
  { id: "income", label: "Income" },
  { id: "expenses", label: "Outflow" },
  { id: "debts", label: "Debts" },
  { id: "savings", label: "Savings & Goals" },
  { id: "recovery", label: "Recovery" },
];

const EXPORT_SCOPES: Array<{ value: ReportScope; label: string }> = [
  { value: "all", label: "Complete Financial Workbook (All Data)" },
  { value: "categories", label: "Outflow Plan Categories" },
  { value: "income", label: "Income Report" },
  { value: "expenses", label: "Outflow & Categories Report" },
  { value: "debts", label: "Debts & Credit Cards Report" },
  { value: "savings", label: "Savings & Goals Report" },
  { value: "investments", label: "Investments Report" },
  { value: "recovery", label: "Recovery & Streaks Report" },
];

function shiftMonth(monthYear: string, deltaMonths: number): string {
  const [yStr, mStr] = monthYear.split("-");
  const now = new Date();
  const y = Number(yStr) || now.getFullYear();
  const m = (Number(mStr) || now.getMonth() + 1) - 1;
  const total = y * 12 + m + deltaMonths;
  const outY = Math.floor(total / 12);
  const outM = ((total % 12) + 12) % 12;
  return `${outY}-${String(outM + 1).padStart(2, "0")}`;
}

function monthBounds(monthYear: string): { start: string; end: string } {
  const [yStr, mStr] = monthYear.split("-");
  const now = new Date();
  const year = Number(yStr) || now.getFullYear();
  const month = Number(mStr) || now.getMonth() + 1;
  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, "0");
  const dd = String(lastDay).padStart(2, "0");
  return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${dd}` };
}

function monthsBetween(startMonth: string, endMonth: string): string[] {
  const [sy, sm] = startMonth.split("-").map(Number);
  const [ey, em] = endMonth.split("-").map(Number);
  if (!sy || !sm || !ey || !em) return [startMonth];
  const sIdx = sy * 12 + (sm - 1);
  const eIdx = ey * 12 + (em - 1);
  const out: string[] = [];
  for (let i = sIdx; i <= eIdx && out.length < 25; i++) {
    const y = Math.floor(i / 12);
    const m = (i % 12) + 1;
    out.push(`${y}-${String(m).padStart(2, "0")}`);
  }
  return out;
}

export function OverviewDashboard({
  data,
  onNavigateTab,
  onNotify,
  onLoadMonthlySeries,
  onLoadRangeTransactions,
  onLoadRangeReportData,
  onExportPdf,
}: OverviewDashboardProps) {
  const { minDate, maxDate } = getAllowedDateBounds();
  const { currency, monthYear } = data;
  const activeBounds = useMemo(() => monthBounds(monthYear), [monthYear]);

  // Multi-Metric Graph state: selectable past (0..12) and future (0..12) months
  const [activeSeriesIds, setActiveSeriesIds] = useState<string[]>([
    "income",
    "expenses",
    "debts",
    "savings",
  ]);
  const [chartMode, setChartMode] = useState<"bar" | "line">("bar");
  const [pastMonths, setPastMonths] = useState<number>(3);
  const [futureMonths, setFutureMonths] = useState<number>(6);
  const [monthlySeriesData, setMonthlySeriesData] = useState<MonthlySeriesResponse | null>(null);
  const [seriesLoading, setSeriesLoading] = useState(false);

  // Top Categories selector: single month or custom date range
  const [topCatMode, setTopCatMode] = useState<"month" | "range">("month");
  const [topCatMonth, setTopCatMonth] = useState<string>(monthYear);
  const [topCatStart, setTopCatStart] = useState<string>(activeBounds.start);
  const [topCatEnd, setTopCatEnd] = useState<string>(activeBounds.end);
  const [topCatTransactions, setTopCatTransactions] = useState<TransactionRead[] | null>(null);

  // Financial Reports date range
  const [reportStart, setReportStart] = useState<string>(activeBounds.start);
  const [reportEnd, setReportEnd] = useState<string>(activeBounds.end);
  const [rangeReportData, setRangeReportData] = useState<RangeReportData | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  // Export state
  const [exportScope, setExportScope] = useState<ReportScope>("all");
  const [exportingPdf, setExportingPdf] = useState(false);
  const [activeReport, setActiveReport] = useState<ReportTabId>("categories");

  // Sync defaults when active month changes in TopNavbar
  useEffect(() => {
    const b = monthBounds(monthYear);
    setTopCatMonth(monthYear);
    setTopCatStart(b.start);
    setTopCatEnd(b.end);
    setTopCatTransactions(null);
    setReportStart(b.start);
    setReportEnd(b.end);
    setRangeReportData(null);
  }, [monthYear]);

  // Fetch multi-metric monthly series whenever range or anchor month changes
  useEffect(() => {
    if (!onLoadMonthlySeries) {
      setMonthlySeriesData(null);
      return;
    }
    const startM = shiftMonth(monthYear, -pastMonths);
    const endM = shiftMonth(monthYear, futureMonths);
    let cancelled = false;
    setSeriesLoading(true);
    void onLoadMonthlySeries(startM, endM, monthYear)
      .then((res) => {
        if (!cancelled) setMonthlySeriesData(res);
      })
      .finally(() => {
        if (!cancelled) setSeriesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [onLoadMonthlySeries, monthYear, pastMonths, futureMonths, data.transactions.length, data.debts.length]);

  // Fetch Top Categories transactions when viewing a different month or custom range
  useEffect(() => {
    if (!onLoadRangeTransactions) {
      setTopCatTransactions(null);
      return;
    }
    if (topCatMode === "month" && topCatMonth === monthYear) {
      setTopCatTransactions(null);
      return;
    }
    const start = topCatMode === "month" ? monthBounds(topCatMonth).start : topCatStart;
    const end = topCatMode === "month" ? monthBounds(topCatMonth).end : topCatEnd;
    if (!start || !end || start > end) return;
    let cancelled = false;
    void onLoadRangeTransactions(start, end).then((txs) => {
      if (!cancelled) setTopCatTransactions(txs);
    });
    return () => {
      cancelled = true;
    };
  }, [onLoadRangeTransactions, topCatMode, topCatMonth, topCatStart, topCatEnd, monthYear]);

  // Fetch Financial Reports range data when date range differs from active month
  const isCustomReportRange =
    reportStart !== activeBounds.start || reportEnd !== activeBounds.end;

  useEffect(() => {
    if (!onLoadRangeReportData || !isCustomReportRange) {
      setRangeReportData(null);
      return;
    }
    if (!reportStart || !reportEnd || reportStart > reportEnd) return;
    let cancelled = false;
    setReportLoading(true);
    void onLoadRangeReportData(reportStart, reportEnd)
      .then((res) => {
        if (!cancelled) setRangeReportData(res);
      })
      .finally(() => {
        if (!cancelled) setReportLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [onLoadRangeReportData, isCustomReportRange, reportStart, reportEnd]);

  function toggleSeries(seriesId: string): void {
    setActiveSeriesIds((prev) =>
      prev.includes(seriesId) ? prev.filter((id) => id !== seriesId) : [...prev, seriesId],
    );
  }

  // Build multi-series trajectory from backend actuals+projections (or local fallback)
  const { xLabels, multiSeries } = useMemo(() => {
    if (
      monthlySeriesData &&
      Array.isArray(monthlySeriesData.points) &&
      monthlySeriesData.points.length > 0
    ) {
      const pts = monthlySeriesData.points;
      const labels = pts.map((p) => (p.is_projected ? `${p.month_year}*` : p.month_year));
      const items: MultiSeriesItem[] = [
        { id: "income", label: "Income", color: "#2563eb", values: pts.map((p) => Number(p.income)) },
        {
          id: "expenses",
          label: "Outflow",
          color: "#ef4444",
          values: pts.map((p) => Number(p.expenses)),
        },
        { id: "debts", label: "Debts", color: "#f59e0b", values: pts.map((p) => Number(p.debts)) },
        {
          id: "savings",
          label: "Savings",
          color: "#10b981",
          values: pts.map((p) => Number(p.savings)),
        },
        {
          id: "investments",
          label: "Investments",
          color: "#8b5cf6",
          values: pts.map((p) => Number(p.investments)),
        },
        {
          id: "net_worth",
          label: "Net Worth",
          color: "#0d9488",
          values: pts.map((p) => Number(p.net_worth)),
        },
      ];
      return { xLabels: labels, multiSeries: items };
    }

    const startM = shiftMonth(monthYear, -pastMonths);
    const endM = shiftMonth(monthYear, futureMonths);
    const months = monthsBetween(startM, endM);
    const anchorIdx = Math.max(0, months.indexOf(monthYear));

    const monthlyIncome = Number(data.cashFlow?.normalized_monthly_net_income ?? 0);
    const actualIncomeM0 = Number(data.cashFlow?.actual_monthly_income ?? 0);
    const monthlyExpensesM0 = data.transactions.reduce((acc, tx) => acc + Number(tx.amount), 0);
    const plannedExpenses = Number(data.plan?.total_planned_allocations ?? 0) || monthlyExpensesM0;
    const baseDebt = data.debts
      .filter((d) => d.status === "active")
      .reduce((acc, d) => acc + Number(d.balance), 0);
    const monthlyDebtPlanned = data.debts
      .filter((d) => d.status === "active")
      .reduce((acc, d) => acc + Number(d.planned_payment), 0);
    const baseSavings = Number(data.netWorth?.total_savings ?? 0);
    const monthlySavings = Number(data.plan?.savings_total ?? 0);
    const baseInvestments = Number(data.netWorth?.total_investments ?? 0);
    const monthlyInvContrib = data.investments.reduce(
      (acc, h) => acc + Number(h.monthly_contribution),
      0,
    );
    const schedule = data.amortization?.schedule ?? [];

    const labels = months.map((m, i) => (i > anchorIdx ? `${m}*` : m));
    const incomeVals = months.map((_, i) =>
      i === anchorIdx ? Math.max(monthlyIncome, actualIncomeM0) : monthlyIncome,
    );
    const expenseVals = months.map((_, i) =>
      i <= anchorIdx ? monthlyExpensesM0 : plannedExpenses,
    );
    const debtVals = months.map((_, i) => {
      if (i <= anchorIdx) return baseDebt;
      const ahead = i - anchorIdx;
      const step = schedule[ahead - 1];
      if (step) return Number(step.remaining_balance);
      return Math.max(0, baseDebt - monthlyDebtPlanned * ahead);
    });
    const savingsVals = months.map((_, i) =>
      i <= anchorIdx ? baseSavings : baseSavings + monthlySavings * (i - anchorIdx),
    );
    const investmentVals = months.map((_, i) =>
      i <= anchorIdx ? baseInvestments : baseInvestments + monthlyInvContrib * (i - anchorIdx),
    );
    const netWorthVals = months.map(
      (_, i) => (savingsVals[i] ?? 0) + (investmentVals[i] ?? 0) - (debtVals[i] ?? 0),
    );

    const items: MultiSeriesItem[] = [
      { id: "income", label: "Income", color: "#2563eb", values: incomeVals },
      { id: "expenses", label: "Outflow", color: "#ef4444", values: expenseVals },
      { id: "debts", label: "Debts", color: "#f59e0b", values: debtVals },
      { id: "savings", label: "Savings", color: "#10b981", values: savingsVals },
      { id: "investments", label: "Investments", color: "#8b5cf6", values: investmentVals },
      { id: "net_worth", label: "Net Worth", color: "#0d9488", values: netWorthVals },
    ];
    return { xLabels: labels, multiSeries: items };
  }, [monthlySeriesData, data, monthYear, pastMonths, futureMonths]);

  // Helper to aggregate category rows for any transaction list
  function buildCategoryRows(txList: TransactionRead[], includePlanned: boolean) {
    const activeCats = (data.plan?.categories ?? []).filter((c) => !c.is_archived);
    const activeById = new Map(activeCats.map((c) => [c.id, c]));
    const activeByName = new Map<string, (typeof activeCats)[number]>();
    for (const c of activeCats) {
      const norm = c.name.trim().toLowerCase();
      if (norm && !activeByName.has(norm)) activeByName.set(norm, c);
    }

    const spentMap = new Map<string, number>();
    const extraNamedTotals = new Map<string, { name: string; total: number }>();
    let uncat = 0;
    for (const tx of txList) {
      const amt = Number(tx.amount) || 0;
      if (tx.category_id && activeById.has(tx.category_id)) {
        spentMap.set(tx.category_id, (spentMap.get(tx.category_id) ?? 0) + amt);
      } else {
        const txCatName = tx.category_name?.trim() ?? "";
        const byName = txCatName ? activeByName.get(txCatName.toLowerCase()) : undefined;
        if (byName) {
          spentMap.set(byName.id, (spentMap.get(byName.id) ?? 0) + amt);
        } else if (txCatName) {
          const key = txCatName.toLowerCase();
          const cur = extraNamedTotals.get(key);
          extraNamedTotals.set(key, {
            name: cur?.name ?? txCatName,
            total: (cur?.total ?? 0) + amt,
          });
        } else {
          uncat += amt;
        }
      }
    }

    const rows = activeCats.map((c) => {
      const planned = includePlanned ? Number(c.planned_amount) || 0 : 0;
      const actual = spentMap.get(c.id) ?? 0;
      return {
        id: c.id,
        name: c.name,
        type: c.type,
        planned,
        actual,
        remaining: planned - actual,
      };
    });
    for (const [key, entry] of extraNamedTotals.entries()) {
      rows.push({
        id: `__named__:${key}`,
        name: entry.name,
        type: "variable",
        planned: 0,
        actual: entry.total,
        remaining: -entry.total,
      });
    }
    if (uncat > 0) {
      rows.push({
        id: "__uncat__",
        name: "Uncategorized",
        type: "variable",
        planned: 0,
        actual: uncat,
        remaining: -uncat,
      });
    }
    return rows;
  }

  // Top Categories rows (month or date range)
  const effectiveTopCatTxs = topCatTransactions ?? data.transactions;
  const topCatRows = useMemo(
    () => buildCategoryRows(effectiveTopCatTxs, topCatMode === "month" && topCatMonth === monthYear),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.plan, effectiveTopCatTxs, topCatMode, topCatMonth, monthYear],
  );

  const topCategoryBars = topCatRows
    .filter((r) => (topCatMode === "range" ? r.actual > 0 : r.planned > 0 || r.actual > 0))
    .sort((a, b) =>
      topCatMode === "range"
        ? b.actual - a.actual
        : Math.max(b.actual, b.planned) - Math.max(a.actual, a.planned),
    )
    .slice(0, 8)
    .map((r) => ({
      label: r.name,
      sublabel:
        r.planned > 0 ? `Planned ${formatCurrency(r.planned.toFixed(2), currency)}` : undefined,
      value: r.actual > 0 ? r.actual : r.planned,
      tone:
        r.actual > r.planned && r.planned > 0
          ? ("danger" as const)
          : r.type === "savings"
            ? ("positive" as const)
            : ("primary" as const),
    }));

  // Financial Reports effective dataset (active month OR custom date range)
  const reportTxs = rangeReportData?.transactions ?? data.transactions;
  const reportPaychecks = rangeReportData?.paychecks ?? data.paychecks;
  const reportGigJobs = rangeReportData?.gigJobs ?? data.gigJobs;
  const reportPeriodLabel = isCustomReportRange ? `${reportStart} to ${reportEnd}` : monthYear;

  const categoryReportRows = useMemo(
    () => buildCategoryRows(reportTxs, !isCustomReportRange),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.plan, reportTxs, isCustomReportRange],
  );

  const reportActualIncome = useMemo(() => {
    if (!isCustomReportRange && data.cashFlow) {
      return Number(data.cashFlow.actual_monthly_income ?? 0);
    }
    const paySum = reportPaychecks.reduce((acc, p) => acc + Number(p.net_amount), 0);
    const gigSum = reportGigJobs.reduce((acc, g) => acc + Number(g.base_currency_amount), 0);
    return paySum + gigSum;
  }, [isCustomReportRange, data.cashFlow, reportPaychecks, reportGigJobs]);

  const totalReportExpenses = reportTxs.reduce((acc, tx) => acc + Number(tx.amount), 0);
  const activeDebts = data.debts.filter((d) => d.status === "active");

  async function handleExport(
    format: "excel" | "pdf" | "txt",
    scopeOverride?: ReportScope,
  ): Promise<void> {
    const scope = scopeOverride ?? exportScope;
    const effectiveExportData: FinancialExportData = isCustomReportRange
      ? {
          ...data,
          monthYear: reportPeriodLabel,
          transactions: reportTxs,
          paychecks: reportPaychecks,
          gigJobs: reportGigJobs,
        }
      : data;
    const sheets = buildFinancialReportSheets(effectiveExportData, scope);
    const title = `Money Plan — ${scope.toUpperCase()} Report`;
    const subtitle = `Period: ${reportPeriodLabel} | Currency: ${currency}${data.displayName ? ` | Member: ${data.displayName}` : ""}`;
    const safePeriod = reportPeriodLabel.replace(/[^a-zA-Z0-9_-]+/g, "_");
    const baseName = `money-plan-${scope}-${safePeriod}`;

    if (format === "excel") {
      const xml = buildExcelWorkbookXml(sheets);
      triggerDownload(`${baseName}.xls`, xml, "application/vnd.ms-excel");
      onNotify?.(`Exported Excel workbook (${sheets.length} sheet${sheets.length === 1 ? "" : "s"}).`);
      return;
    }
    if (format === "pdf") {
      if (onExportPdf) {
        setExportingPdf(true);
        try {
          const netDelta = reportActualIncome - totalReportExpenses;
          const kpis: ReportKpiItem[] = [
            {
              label: "Actual Income",
              value: formatCurrency(reportActualIncome.toFixed(2), currency),
              sublabel: reportPeriodLabel,
              tone: "positive",
            },
            {
              label: "Total Outflow",
              value: formatCurrency(totalReportExpenses.toFixed(2), currency),
              sublabel: `${reportTxs.length} transaction(s)`,
              tone: "danger",
            },
            {
              label: netDelta >= 0 ? "Net Surplus" : "Net Shortfall",
              value: `${netDelta >= 0 ? "+" : "-"}${formatCurrency(Math.abs(netDelta).toFixed(2), currency)}`,
              sublabel: "Income minus Outflow",
              tone: netDelta >= 0 ? "positive" : "danger",
            },
            {
              label: "Unified Net Worth",
              value: formatCurrency(data.netWorth?.net_worth ?? "0.00", currency),
              sublabel: `${activeDebts.length} active debt(s)`,
              tone: "accent",
            },
          ];
          const ok = await onExportPdf(
            {
              title,
              subtitle,
              period_label: reportPeriodLabel,
              currency,
              member_name: data.displayName ?? "",
              kpis,
              sheets,
            },
            `${baseName}.pdf`,
          );
          if (ok) return;
        } finally {
          setExportingPdf(false);
        }
      }
      const pdfBytes = buildPdfDocument(title, subtitle, sheets);
      triggerDownload(`${baseName}.pdf`, pdfBytes, "application/pdf");
      onNotify?.(`Exported PDF report (${baseName}.pdf).`);
      return;
    }
    const txt = buildTextReport(title, subtitle, sheets);
    triggerDownload(`${baseName}.txt`, txt, "text/plain;charset=utf-8");
    onNotify?.(`Exported TXT report (${baseName}.txt).`);
  }

  return (
    <div data-component="overview-dashboard" className="space-y-6">
      {/* Live Itemized Investments & Debts Hourly / Per-Second Ticker */}
      <InvestmentDebtTicker
        currency={currency}
        investments={data.investments}
        debts={data.debts}
        onNavigateTab={onNavigateTab}
      />

      {/* Diverging Income vs Outflow Data Visualization */}
      <IncomeOutflowDivergingChart
        currency={currency}
        monthYear={monthYear}
        cashFlow={data.cashFlow}
        plan={data.plan}
        transactions={data.transactions}
      />

      {/* Multi-Series Interactive Graph (Past + Future up to 12 Months) + Top Categories (Month or Range) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div
          className="space-y-2"
          data-help-title="Multi-Metric Graph"
          data-help="Select past and future months (up to 12 months each direction) to compare historical actuals against projected debt payoff, savings, investments, and net worth."
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1 font-medium text-slate-700">
                <span>Past</span>
                <select
                  aria-label="Multi-Metric Past Months"
                  value={pastMonths}
                  onChange={(e) => setPastMonths(Number(e.target.value))}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                >
                  {[0, 1, 3, 6, 9, 12].map((n) => (
                    <option key={n} value={n}>
                      {n} mo
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1 font-medium text-slate-700">
                <span>Future</span>
                <select
                  aria-label="Multi-Metric Future Months"
                  value={futureMonths}
                  onChange={(e) => setFutureMonths(Number(e.target.value))}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                >
                  {[0, 1, 3, 6, 9, 12].map((n) => (
                    <option key={n} value={n}>
                      {n} mo
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => {
                  setPastMonths(6);
                  setFutureMonths(6);
                }}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                -6m / +6m
              </button>
              <button
                type="button"
                onClick={() => {
                  setPastMonths(12);
                  setFutureMonths(0);
                }}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                Past 12m
              </button>
              <button
                type="button"
                onClick={() => {
                  setPastMonths(0);
                  setFutureMonths(12);
                }}
                className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                Next 12m
              </button>
            </div>
          </div>

          <MultiSeriesChartCard
            title={`Multi-Metric Graph (${shiftMonth(monthYear, -pastMonths)} → ${shiftMonth(monthYear, futureMonths)})`}
            subtitle={
              seriesLoading
                ? "Loading historical & projected range..."
                : `Actuals through ${monthYear} · *Projected after`
            }
            currency={currency}
            xLabels={xLabels}
            series={multiSeries}
            activeSeriesIds={activeSeriesIds}
            onToggleSeries={toggleSeries}
            mode={chartMode}
            onModeChange={setChartMode}
          />
        </div>

        <div
          className="space-y-2"
          data-help-title="Top Outflow Categories"
          data-help="Inspect your largest categories for any single month or across a custom date range."
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-xs">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setTopCatMode("month")}
                className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                  topCatMode === "month"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Month
              </button>
              <button
                type="button"
                onClick={() => setTopCatMode("range")}
                className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                  topCatMode === "range"
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Time Range
              </button>
            </div>

            {topCatMode === "month" ? (
              <input
                aria-label="Top Categories Month"
                type="month"
                value={topCatMonth}
                onChange={(e) => setTopCatMonth(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
              />
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  aria-label="Top Categories Start Date"
                  type="date"
                  min={minDate}
                  max={maxDate}
                  value={topCatStart}
                  onChange={(e) => setTopCatStart(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                />
                <span className="text-slate-400">to</span>
                <input
                  aria-label="Top Categories End Date"
                  type="date"
                  min={minDate}
                  max={maxDate}
                  value={topCatEnd}
                  onChange={(e) => setTopCatEnd(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => {
                    setTopCatStart(monthBounds(shiftMonth(monthYear, -2)).start);
                    setTopCatEnd(activeBounds.end);
                  }}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  3 Mo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTopCatStart(`${monthYear.slice(0, 4)}-01-01`);
                    setTopCatEnd(activeBounds.end);
                  }}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  YTD
                </button>
              </div>
            )}
          </div>

          <BarChartCard
            title={
              topCatMode === "month"
                ? `Top Categories (${topCatMonth})`
                : `Top Categories (${topCatStart} → ${topCatEnd})`
            }
            currency={currency}
            data={topCategoryBars}
            emptyMessage="No category figures for this period."
          />
        </div>
      </div>

      {/* Export Center: HTML-to-PDF / Excel / TXT */}
      <CollapsibleCard
        cardId="overview-export-reports"
        title="Export Reports"
        dataHelpTitle="Export Reports"
        dataHelp="Download a styled HTML-based PDF report, single-scope report, or complete multi-sheet Excel workbook covering your selected date range."
        bodyClassName="space-y-3"
        headerActions={
          <button
            type="button"
            onClick={() => void handleExport("excel", "all")}
            className="rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Export All Data (Multi-Sheet Excel)
          </button>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <span>Scope</span>
            <select
              aria-label="Export Report Scope"
              value={exportScope}
              onChange={(e) => setExportScope(e.target.value as ReportScope)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
            >
              {EXPORT_SCOPES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => void handleExport("excel")}
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            Export Excel (.xls)
          </button>
          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => void handleExport("pdf")}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            {exportingPdf ? "Rendering PDF..." : "Export PDF (.pdf)"}
          </button>
          <button
            type="button"
            onClick={() => void handleExport("txt")}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            Export TXT (.txt)
          </button>
        </div>
      </CollapsibleCard>

      {/* Interactive Financial Reports with Date Range */}
      <CollapsibleCard
        cardId="overview-financial-reports"
        className="sm:p-6"
        bodyClassName="space-y-4"
        title={`Financial Reports (${reportPeriodLabel})`}
        titleClassName="text-lg font-semibold text-slate-900"
        dataHelpTitle="Financial Reports"
        dataHelp="Filter reports by any date range and switch between Categories, Income, Outflow, Debts, Savings & Goals, and Recovery."
        headerActions={
          <div role="tablist" aria-label="Financial Report Selector" className="flex flex-wrap gap-1.5">
            {REPORT_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeReport === tab.id}
                onClick={() => setActiveReport(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  activeReport === tab.id
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        }
      >
        {/* Date Range Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 font-medium text-slate-700">
              <span>From</span>
              <input
                aria-label="Financial Reports Start Date"
                type="date"
                min={minDate}
                max={maxDate}
                value={reportStart}
                onChange={(e) => setReportStart(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
              />
            </label>
            <label className="flex items-center gap-1.5 font-medium text-slate-700">
              <span>To</span>
              <input
                aria-label="Financial Reports End Date"
                type="date"
                min={minDate}
                max={maxDate}
                value={reportEnd}
                onChange={(e) => setReportEnd(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
              />
            </label>
            {reportLoading && <span className="text-slate-500">Loading range...</span>}
          </div>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => {
                setReportStart(activeBounds.start);
                setReportEnd(activeBounds.end);
              }}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Active Month
            </button>
            <button
              type="button"
              onClick={() => {
                setReportStart(monthBounds(shiftMonth(monthYear, -2)).start);
                setReportEnd(activeBounds.end);
              }}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Last 3 Mo
            </button>
            <button
              type="button"
              onClick={() => {
                setReportStart(monthBounds(shiftMonth(monthYear, -5)).start);
                setReportEnd(activeBounds.end);
              }}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              Last 6 Mo
            </button>
            <button
              type="button"
              onClick={() => {
                setReportStart(`${monthYear.slice(0, 4)}-01-01`);
                setReportEnd(activeBounds.end);
              }}
              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              YTD
            </button>
          </div>
        </div>

        {activeReport === "categories" && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3 text-right">Planned</th>
                  <th className="py-2 pr-3 text-right">Actual ({reportPeriodLabel})</th>
                  <th className="py-2 text-right">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categoryReportRows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2 pr-3 font-medium text-slate-900">{row.name}</td>
                    <td className="py-2 pr-3 text-slate-600">{row.type}</td>
                    <td className="py-2 pr-3 text-right font-mono">
                      {formatCurrency(row.planned.toFixed(2), currency)}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono">
                      {formatCurrency(row.actual.toFixed(2), currency)}
                    </td>
                    <td
                      className={`py-2 text-right font-mono font-semibold ${
                        row.remaining < 0 ? "text-red-700" : "text-emerald-700"
                      }`}
                    >
                      {formatCurrency(row.remaining.toFixed(2), currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeReport === "income" && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Normalized Monthly Net</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900">
                  {formatCurrency(data.cashFlow?.normalized_monthly_net_income ?? "0.00", currency)}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Actual Recorded ({reportPeriodLabel})</p>
                <p className="mt-1 font-mono text-base font-bold text-emerald-700">
                  {formatCurrency(reportActualIncome.toFixed(2), currency)}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Active Streams / Entries</p>
                <p className="mt-1 text-base font-bold text-slate-900">
                  {data.incomeSources.length} streams •{" "}
                  {reportPaychecks.length + reportGigJobs.length} entries
                </p>
              </div>
            </div>
            {(data.cashFlow?.streams ?? []).length > 0 && (
              <ul className="divide-y divide-slate-100 text-xs">
                {data.cashFlow?.streams.map((s) => (
                  <li key={s.source_id} className="flex justify-between py-2">
                    <span className="font-medium text-slate-900">
                      {s.name} ({s.pay_structure.replaceAll("_", " ")})
                    </span>
                    <span className="font-mono text-slate-700">
                      Norm: {formatCurrency(s.normalized_monthly_net, currency)} • Actual:{" "}
                      {formatCurrency(s.actual_month_total, currency)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {activeReport === "expenses" && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Total Outflow ({reportPeriodLabel})</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900">
                  {formatCurrency(totalReportExpenses.toFixed(2), currency)}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Transactions Count</p>
                <p className="mt-1 text-base font-bold text-slate-900">{reportTxs.length}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Unsecured Debt Charges</p>
                <p className="mt-1 text-base font-bold text-red-700">
                  {reportTxs.filter((t) => t.is_unsecured_debt).length}
                </p>
              </div>
            </div>
            {reportTxs.length > 0 && (
              <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto text-xs">
                {reportTxs.map((tx) => (
                  <li key={tx.id} className="flex justify-between py-1.5">
                    <span>
                      <strong>{tx.merchant || "Outflow"}</strong> ({tx.date})
                    </span>
                    <span className="font-mono">{formatCurrency(tx.amount, currency)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {activeReport === "debts" && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">
              {activeDebts.length} active account(s) • Total balance:{" "}
              <strong className="font-mono text-slate-900">
                {formatCurrency(
                  activeDebts.reduce((a, d) => a + Number(d.balance), 0).toFixed(2),
                  currency,
                )}
              </strong>
              {data.amortization &&
                ` • Projected debt-free: ${data.amortization.debt_free_date} (${data.amortization.months_to_payoff} mo)`}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-slate-200 uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Creditor</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3 text-right">Balance</th>
                    <th className="py-2 pr-3 text-right">APR</th>
                    <th className="py-2 pr-3 text-right">Est. Monthly Int.</th>
                    <th className="py-2 text-right">Planned / Min</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.debts.map((d) => {
                    const estInt = (Number(d.balance) * Number(d.apr)) / 100 / 12;
                    return (
                      <tr key={d.id}>
                        <td className="py-2 pr-3 font-medium text-slate-900">{d.creditor_name}</td>
                        <td className="py-2 pr-3">{d.status}</td>
                        <td className="py-2 pr-3 text-right font-mono">
                          {formatCurrency(d.balance, currency)}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono">{d.apr}%</td>
                        <td className="py-2 pr-3 text-right font-mono">
                          {formatCurrency(estInt.toFixed(2), currency)}
                        </td>
                        <td className="py-2 text-right font-mono">
                          {formatCurrency(d.planned_payment, currency)} /{" "}
                          {formatCurrency(d.min_payment, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeReport === "savings" && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-600">
              Total Savings:{" "}
              <strong className="font-mono text-slate-900">
                {formatCurrency(data.netWorth?.total_savings ?? "0.00", currency)}
              </strong>{" "}
              • Total Investments:{" "}
              <strong className="font-mono text-slate-900">
                {formatCurrency(data.netWorth?.total_investments ?? "0.00", currency)}
              </strong>
            </p>
            {data.savingsGoals.length === 0 ? (
              <p className="text-slate-500">No savings goals recorded yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.savingsGoals.map((g) => (
                  <li key={g.id} className="flex justify-between py-2">
                    <span className="font-medium text-slate-900">
                      {g.name} ({g.goal_type})
                    </span>
                    <span className="font-mono">
                      {formatCurrency(g.current_amount, currency)} /{" "}
                      {formatCurrency(g.target_amount, currency)} ({g.percent_funded}%)
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {activeReport === "recovery" && (
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-slate-500">Zero-Debting Streak</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {data.streaks?.current_streak_days ?? 0} days (Longest:{" "}
                {data.streaks?.longest_streak_days ?? 0})
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-slate-500">Month Abstinence ({monthYear})</p>
              <p className="mt-1 text-base font-bold text-emerald-700">
                {data.streaks?.month_summary.abstinent_days ?? 0} abstinent /{" "}
                {data.streaks?.month_summary.lapse_days ?? 0} lapse
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-slate-500">Triggers &amp; Urge Conversion</p>
              <p className="mt-1 text-base font-bold text-slate-900">
                {data.triggerSummary?.total_triggers ?? 0} logged •{" "}
                {(Number(data.triggerSummary?.urge_to_spend_conversion_rate ?? 0) * 100).toFixed(0)}
                % spent
              </p>
            </div>
          </div>
        )}
      </CollapsibleCard>

      {/* Quick Module Launchers */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <CollapsibleCard
          cardId="overview-launcher-income-spending"
          as="article"
          headingAs="h3"
          compact={true}
          title="Income & Outflow"
          titleClassName="text-sm font-semibold text-slate-900"
        >
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab("income")}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Open Income
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("spending")}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Open Outflow
            </button>
          </div>
        </CollapsibleCard>
        <CollapsibleCard
          cardId="overview-launcher-debts-wealth"
          as="article"
          headingAs="h3"
          compact={true}
          title="Debts, PRG & Wealth"
          titleClassName="text-sm font-semibold text-slate-900"
        >
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab("accounts")}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Open Accounts
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("debts")}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Open Debts
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("pressure-relief")}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Open PRG
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("wealth")}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Open Wealth
            </button>
          </div>
        </CollapsibleCard>
        <CollapsibleCard
          cardId="overview-launcher-recovery-sponsor"
          as="article"
          headingAs="h3"
          compact={true}
          title="Recovery & Sponsorship"
          titleClassName="text-sm font-semibold text-slate-900"
        >
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab("recovery")}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Open Recovery
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab("sponsor")}
              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Open Sponsor Sharing
            </button>
          </div>
        </CollapsibleCard>
      </section>
    </div>
  );
}
