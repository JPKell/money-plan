"use client";
/**
 * Purpose: Interactive Flexible Income & Cash-Flow panel with clear projection guidance, simplified gig/paycheck forms, ledgers, and progress chart.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/IncomePanel.test.tsx
 * Invariants: Uses step="any" for whole/decimal inputs; never resets forms on error; only $ amount required for gig/paycheck logging.
 */

import { useEffect, useState, type FormEvent } from "react";
import { formatCurrency, getAllowedDateBounds } from "../lib/format";
import type {
  GigJobCreate,
  GigJobRead,
  GigJobUpdate,
  IncomeSourceCreate,
  IncomeSourceRead,
  IncomeSourceUpdate,
  MonthlyCashFlowSummary,
  PaycheckCreate,
  PaycheckRead,
  PaycheckUpdate,
  PaymentAccountRead,
  PayStructure,
  ProjectionMode,
  ShortfallForecastRequest,
  ShortfallForecastResponse,
  SuggestionField,
  SuggestionItem,
} from "../types/api";
import { AutocompleteInput } from "./AutocompleteInput";
import { CollapsibleCard } from "./CollapsibleCard";
import { BarChartCard } from "./ProgressCharts";

export interface IncomePanelProps {
  currency: string;
  monthYear: string;
  isAuthenticated: boolean;
  sources: IncomeSourceRead[];
  paychecks: PaycheckRead[];
  gigJobs: GigJobRead[];
  accounts?: PaymentAccountRead[];
  cashFlow: MonthlyCashFlowSummary | null;
  shortfallForecast: ShortfallForecastResponse | null;
  onCreateSource: (payload: IncomeSourceCreate) => Promise<boolean>;
  onUpdateSource?: (sourceId: string, payload: IncomeSourceUpdate) => Promise<boolean>;
  onDeleteSource?: (sourceId: string) => Promise<boolean>;
  onRecordPaycheck: (payload: PaycheckCreate) => Promise<boolean>;
  onUpdatePaycheck?: (paycheckId: string, payload: PaycheckUpdate) => Promise<boolean>;
  onDeletePaycheck?: (paycheckId: string) => Promise<boolean>;
  onRecordGigJob: (payload: GigJobCreate) => Promise<boolean>;
  onUpdateGigJob?: (jobId: string, payload: GigJobUpdate) => Promise<boolean>;
  onDeleteGigJob?: (jobId: string) => Promise<boolean>;
  onForecastShortfall: (payload: ShortfallForecastRequest) => Promise<boolean>;
  onFetchSuggestions?: (field: SuggestionField, query: string) => Promise<SuggestionItem[]>;
}

const PAY_STRUCTURES: Array<{
  value: PayStructure;
  label: string;
  defaultMode: ProjectionMode;
  hint: string;
}> = [
  {
    value: "biweekly_variable",
    label: "Biweekly Variable Paychecks",
    defaultMode: "rolling_average",
    hint: "Paid every 2 weeks with varying amounts. Log paychecks below to normalize monthly income.",
  },
  {
    value: "weekly_variable",
    label: "Weekly Variable Paychecks",
    defaultMode: "rolling_average",
    hint: "Paid weekly with varying amounts. Normalized across 52 weeks/yr or conservative 4-week baseline.",
  },
  {
    value: "hourly_variable",
    label: "Fluctuating Hourly Shifts",
    defaultMode: "hourly_extrapolation",
    hint: "Hours vary week to week. Log paychecks with hours worked to calculate effective hourly rate.",
  },
  {
    value: "gig_bit_work",
    label: "Gig / Bit Work",
    defaultMode: "monthly_actuals",
    hint: "Odd jobs, freelance, or contract gigs. Record each payout below—only the $ amount is required.",
  },
  {
    value: "fixed_monthly",
    label: "Fixed Monthly Salary",
    defaultMode: "monthly_actuals",
    hint: "Consistent monthly salary or benefit amount.",
  },
];

const PROJECTION_MODES: Array<{ value: ProjectionMode; label: string; help: string }> = [
  {
    value: "rolling_average",
    label: "Rolling Average (26/12 or lookback average)",
    help: "Averages your recent paychecks/gigs across the lookback window and normalizes to a full month (e.g., biweekly avg × 26 ÷ 12).",
  },
  {
    value: "conservative_two_paycheck",
    label: "Conservative 2-Paycheck Baseline",
    help: "Assumes only 2 biweekly paychecks (or 4 weekly paychecks) per month so extra 3-paycheck months stay a pure buffer.",
  },
  {
    value: "hourly_extrapolation",
    label: "Hourly Rate Extrapolation",
    help: "Uses your effective net $/hr from logged hours × Target Weekly Hours × 4.33 weeks/month.",
  },
  {
    value: "monthly_actuals",
    label: "Monthly Actuals (Exact Month Total)",
    help: "Uses the exact sum of income recorded inside the selected month without averaging past months.",
  },
];

export function IncomePanel({
  currency,
  monthYear,
  isAuthenticated,
  sources,
  paychecks,
  gigJobs,
  accounts = [],
  cashFlow,
  shortfallForecast,
  onCreateSource,
  onUpdateSource,
  onDeleteSource,
  onRecordPaycheck,
  onUpdatePaycheck,
  onDeletePaycheck,
  onRecordGigJob,
  onUpdateGigJob,
  onDeleteGigJob,
  onForecastShortfall,
  onFetchSuggestions,
}: IncomePanelProps) {
  const { minDate, maxDate } = getAllowedDateBounds();
  const defaultDate = `${monthYear}-15`;

  // Source form
  const [sourceName, setSourceName] = useState("");
  const [payStructure, setPayStructure] = useState<PayStructure>("biweekly_variable");
  const [fixedMonthly, setFixedMonthly] = useState("");
  const [targetHours, setTargetHours] = useState("");
  const [projectionMode, setProjectionMode] = useState<ProjectionMode>("rolling_average");
  const [lookbackDays, setLookbackDays] = useState("90");
  const [sourceAccountId, setSourceAccountId] = useState("");

  // Paycheck form
  const [paySourceId, setPaySourceId] = useState("");
  const [payAccountOverride, setPayAccountOverride] = useState<string | undefined>(undefined);
  const [payDate, setPayDate] = useState(defaultDate);
  const [payNet, setPayNet] = useState("");
  const [payGross, setPayGross] = useState("");
  const [payHours, setPayHours] = useState("");

  // Simplified Gig job form (only $ amount required!)
  const [gigSourceId, setGigSourceId] = useState("");
  const [gigAccountOverride, setGigAccountOverride] = useState<string | undefined>(undefined);
  const [gigDate, setGigDate] = useState(defaultDate);
  const [gigLabel, setGigLabel] = useState("");
  const [gigNet, setGigNet] = useState("");
  const [showGigOptional, setShowGigOptional] = useState(false);
  const [gigRate, setGigRate] = useState("");
  const [gigHours, setGigHours] = useState("");
  const [gigCurrency, setGigCurrency] = useState(currency);
  const [gigFx, setGigFx] = useState("1.0000");

  // Shortfall form
  const [forecastSourceId, setForecastSourceId] = useState("");
  const [scheduledHours, setScheduledHours] = useState("24");
  const [weeklyBaseline, setWeeklyBaseline] = useState("700.00");

  // Inline edit states for paychecks, gig jobs, and sources
  const [editingPayId, setEditingPayId] = useState<string | null>(null);
  const [payEditDraft, setPayEditDraft] = useState<{
    pay_date: string;
    net_amount: string;
    gross_amount: string;
    hours_worked: string;
    payment_account_id: string;
  } | null>(null);
  const [editingGigId, setEditingGigId] = useState<string | null>(null);
  const [gigEditDraft, setGigEditDraft] = useState<{
    job_date: string;
    label: string;
    net_amount: string;
    hours_worked: string;
    payment_account_id: string;
  } | null>(null);
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [sourceEditDraft, setSourceEditDraft] = useState<{
    name: string;
    pay_structure: PayStructure;
    fixed_monthly_amount: string;
    projection_mode: ProjectionMode;
    payment_account_id: string;
  } | null>(null);

  useEffect(() => {
    setPayDate(`${monthYear}-15`);
    setGigDate(`${monthYear}-15`);
  }, [monthYear]);

  const activeAccounts = accounts.filter((a) => a.is_active);
  const accountNameById = new Map(accounts.map((a) => [a.id, a.name]));
  const paycheckSources = sources.filter((s) => s.pay_structure !== "gig_bit_work");
  const gigSources = sources.filter((s) => s.pay_structure === "gig_bit_work");
  const resolvedPaySource = paySourceId || paycheckSources[0]?.id || sources[0]?.id || "";
  const resolvedGigSource = gigSourceId || gigSources[0]?.id || "";
  const resolvedForecastSource = forecastSourceId || sources[0]?.id || "";

  const selectedPaySourceObj = sources.find((s) => s.id === resolvedPaySource);
  const selectedGigSourceObj = sources.find((s) => s.id === resolvedGigSource);
  const resolvedPayAccount =
    payAccountOverride !== undefined
      ? payAccountOverride
      : (selectedPaySourceObj?.payment_account_id ?? "");
  const resolvedGigAccount =
    gigAccountOverride !== undefined
      ? gigAccountOverride
      : (selectedGigSourceObj?.payment_account_id ?? "");

  function formatAccountOption(acc: PaymentAccountRead): string {
    const suffix = acc.last_four ? ` (•••• ${acc.last_four})` : "";
    return `${acc.name}${suffix} — ${acc.account_type.replaceAll("_", " ")}`;
  }

  const selectedStructureMeta = PAY_STRUCTURES.find((p) => p.value === payStructure);
  const selectedModeMeta = PROJECTION_MODES.find((m) => m.value === projectionMode);

  function handlePayStructureChange(next: PayStructure): void {
    setPayStructure(next);
    const meta = PAY_STRUCTURES.find((p) => p.value === next);
    if (meta) {
      setProjectionMode(meta.defaultMode);
    }
  }

  async function handleAddSource(e: FormEvent): Promise<void> {
    e.preventDefault();
    const ok = await onCreateSource({
      name: sourceName.trim(),
      pay_structure: payStructure,
      fixed_monthly_amount: payStructure === "fixed_monthly" && fixedMonthly ? fixedMonthly : null,
      target_weekly_hours: targetHours ? targetHours : null,
      projection_mode: projectionMode,
      lookback_days: Number(lookbackDays) || 90,
      payment_account_id: sourceAccountId || null,
      is_active: true,
    });
    if (ok) {
      setSourceName("");
      setFixedMonthly("");
      setTargetHours("");
      setSourceAccountId("");
    }
  }

  async function handleAddPaycheck(e: FormEvent): Promise<void> {
    e.preventDefault();
    const ok = await onRecordPaycheck({
      income_source_id: resolvedPaySource || null,
      payment_account_id: resolvedPayAccount || null,
      pay_date: payDate || defaultDate,
      net_amount: payNet,
      gross_amount: payGross ? payGross : null,
      hours_worked: payHours ? payHours : null,
    });
    if (ok) {
      setPayNet("");
      setPayGross("");
      setPayHours("");
    }
  }

  async function handleAddGig(e: FormEvent): Promise<void> {
    e.preventDefault();
    const ok = await onRecordGigJob({
      income_source_id: resolvedGigSource || null,
      payment_account_id: resolvedGigAccount || null,
      job_date: gigDate || defaultDate,
      label: gigLabel.trim() || "Gig / Bit Work",
      net_amount: gigNet,
      hourly_rate: gigRate ? gigRate : null,
      hours_worked: gigHours ? gigHours : null,
      currency: gigCurrency.trim().toUpperCase() || currency,
      fx_rate_to_base: gigFx || "1.0000",
    });
    if (ok) {
      setGigLabel("");
      setGigNet("");
      setGigRate("");
      setGigHours("");
    }
  }

  async function handleRunForecast(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!resolvedForecastSource) return;
    await onForecastShortfall({
      income_source_id: resolvedForecastSource,
      scheduled_weekly_hours: scheduledHours,
      weekly_expense_baseline: weeklyBaseline,
    });
  }

  const cashFlowBars = [
    {
      label: `Normalized Income (${monthYear})`,
      value: Number(cashFlow?.normalized_monthly_net_income ?? 0),
      tone: "primary" as const,
    },
    {
      label: `Actual Recorded (${monthYear})`,
      value: Number(cashFlow?.actual_monthly_income ?? 0),
      tone: "positive" as const,
    },
    {
      label: `Expenses (${monthYear})`,
      value: Number(cashFlow?.total_monthly_expenses ?? 0),
      tone: "danger" as const,
    },
    ...(cashFlow?.streams ?? []).map((s) => ({
      label: s.name,
      sublabel: s.pay_structure.replaceAll("_", " "),
      value: Number(s.actual_month_total) > 0 ? Number(s.actual_month_total) : Number(s.normalized_monthly_net),
      tone: "secondary" as const,
    })),
  ].filter((d) => d.value > 0);

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div data-component="income-panel" className="space-y-6">
      {/* Quick Entry Forms First */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CollapsibleCard
          cardId="income-record-paycheck"
          headingAs="h3"
          title="Record Paycheck"
          dataHelpTitle="Record Paycheck"
          dataHelp="Log each paycheck you receive. Only Net Amount is required; adding Hours Worked unlocks your effective hourly take-home rate and weekly shortfall forecasting."
          headerActions={
            <div className="flex gap-1 text-[11px]">
              <button
                type="button"
                onClick={() => setPayDate(`${monthYear}-01`)}
                className="rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-50"
              >
                1st
              </button>
              <button
                type="button"
                onClick={() => setPayDate(`${monthYear}-15`)}
                className="rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-50"
              >
                15th
              </button>
              <button
                type="button"
                onClick={() => setPayDate(todayIso)}
                className="rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-50"
              >
                Today
              </button>
            </div>
          }
        >
          <form onSubmit={(e) => void handleAddPaycheck(e)} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-slate-700">
              Income Stream (optional)
              <select
                aria-label="Paycheck Source"
                value={resolvedPaySource}
                onChange={(e) => {
                  setPaySourceId(e.target.value);
                  setPayAccountOverride(undefined);
                }}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Auto-create / Default Paycheck Stream</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.pay_structure.replaceAll("_", " ")})
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-700">
              Target Account (optional)
              <select
                aria-label="Paycheck Target Account"
                value={resolvedPayAccount}
                onChange={(e) => setPayAccountOverride(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">No target account</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatAccountOption(a)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-700">
              Pay Date
              <input
                aria-label="Pay Date"
                type="date"
                min={minDate}
                max={maxDate}
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-slate-700">
              Net Amount ({currency}) *
              <input
                aria-label="Net Paycheck Amount"
                type="number"
                step="any"
                min="0.01"
                required
                placeholder="1500.00"
                value={payNet}
                onChange={(e) => setPayNet(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Gross (optional)
              <input
                aria-label="Gross Paycheck Amount"
                type="number"
                step="any"
                min="0"
                placeholder="1900.00"
                value={payGross}
                onChange={(e) => setPayGross(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Hours Worked (optional)
              <input
                aria-label="Paycheck Hours Worked"
                type="number"
                step="any"
                min="0"
                placeholder="40"
                value={payHours}
                onChange={(e) => setPayHours(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={!isAuthenticated}
            className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 sm:w-auto"
          >
            Record Paycheck
          </button>
        </form>
        </CollapsibleCard>

        <CollapsibleCard
          cardId="income-record-gig"
          headingAs="h3"
          title="Record Gig / Bit Work"
          dataHelpTitle="Record Gig / Bit Work"
          dataHelp="Enter just the dollar amount made and optionally choose a Gig Stream. Leave stream blank to auto-create a default Gig / Bit Work stream."
        >
          <form onSubmit={(e) => void handleAddGig(e)} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-slate-700">
              Amount Made ({currency}) *
              <input
                aria-label="Gig Net Amount"
                type="number"
                step="any"
                min="0.01"
                required
                placeholder="250.00"
                value={gigNet}
                onChange={(e) => setGigNet(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Gig Stream
              <select
                aria-label="Gig Source"
                value={resolvedGigSource}
                onChange={(e) => {
                  setGigSourceId(e.target.value);
                  setGigAccountOverride(undefined);
                }}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Auto-create / Default Gig Stream</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-700">
              Target Account (optional)
              <select
                aria-label="Gig Target Account"
                value={resolvedGigAccount}
                onChange={(e) => setGigAccountOverride(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">No target account</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatAccountOption(a)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <button
            type="button"
            onClick={() => setShowGigOptional((v) => !v)}
            className="text-xs font-medium text-indigo-700 hover:underline"
          >
            {showGigOptional
              ? "Hide optional details"
              : "+ Optional: label, date, hours, rate, currency"}
          </button>

          {showGigOptional && (
            <div className="space-y-3 rounded-lg bg-slate-50 p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-slate-700">
                  Label / Client (optional)
                  <AutocompleteInput
                    aria-label="Gig Label"
                    placeholder="e.g., Delivery, Tutoring"
                    value={gigLabel}
                    onChange={setGigLabel}
                    onFetchSuggestions={
                      onFetchSuggestions ? (q) => onFetchSuggestions("gig_label", q) : undefined
                    }
                    localSuggestions={gigJobs.map((g) => g.label)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Job Date
                  <input
                    aria-label="Gig Job Date"
                    type="date"
                    min={minDate}
                    max={maxDate}
                    value={gigDate}
                    onChange={(e) => setGigDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <input
                  aria-label="Gig Hourly Rate"
                  type="number"
                  step="any"
                  min="0"
                  placeholder="Rate/hr"
                  value={gigRate}
                  onChange={(e) => setGigRate(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                />
                <input
                  aria-label="Gig Hours Worked"
                  type="number"
                  step="any"
                  min="0"
                  placeholder="Hours"
                  value={gigHours}
                  onChange={(e) => setGigHours(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                />
                <input
                  aria-label="Gig Currency"
                  type="text"
                  maxLength={8}
                  placeholder="CAD"
                  value={gigCurrency}
                  onChange={(e) => setGigCurrency(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                />
                <input
                  aria-label="FX Rate to Base"
                  type="number"
                  step="any"
                  min="0.0001"
                  placeholder="FX Rate"
                  value={gigFx}
                  onChange={(e) => setGigFx(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <button
              type="submit"
              disabled={!isAuthenticated}
              className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 sm:w-auto"
            >
              Record Gig Job
            </button>
          </div>
        </form>
        </CollapsibleCard>
      </div>

      {/* Summary + Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CollapsibleCard
          cardId="income-summary"
          className="sm:p-6"
          title={`Income Summary (${monthYear})`}
          titleClassName="text-lg font-semibold text-slate-900"
          headerActions={
            cashFlow?.effective_hourly_take_home_rate ? (
              <span
                data-help-title="Effective Hourly Take-Home"
                data-help="Total net pay divided by total logged hours across your lookback window—used by the Shortfall Forecaster to estimate upcoming pay."
                className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700"
              >
                Eff. Hourly: {formatCurrency(cashFlow.effective_hourly_take_home_rate, currency)}/hr
              </span>
            ) : undefined
          }
        >

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div
              data-help-title="Normalized / Mo vs Actual"
              data-help="Normalized smooths variable paychecks or gigs into a steady monthly budget baseline (e.g., biweekly average × 26 ÷ 12 or conservative 2-paycheck floor). Actual is strictly the exact cash logged inside this month."
              className="rounded-lg bg-slate-50 p-3"
            >
              <p className="text-xs text-slate-500">Normalized / Mo</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {formatCurrency(cashFlow?.normalized_monthly_net_income ?? "0.00", currency)}
              </p>
            </div>
            <div
              data-help-title="Actual Monthly Income"
              data-help="Exact sum of paychecks and gig jobs dated inside this selected month—unlike Normalized, it does not average across past months."
              className="rounded-lg bg-slate-50 p-3"
            >
              <p className="text-xs text-slate-500">Actual ({monthYear})</p>
              <p className="mt-1 text-lg font-bold text-emerald-700">
                {formatCurrency(cashFlow?.actual_monthly_income ?? "0.00", currency)}
              </p>
            </div>
            <div
              data-help-title="Monthly Expenses"
              data-help="Sum of all transactions recorded in the selected month."
              className="rounded-lg bg-slate-50 p-3"
            >
              <p className="text-xs text-slate-500">Expenses ({monthYear})</p>
              <p className="mt-1 text-lg font-bold text-slate-900">
                {formatCurrency(cashFlow?.total_monthly_expenses ?? "0.00", currency)}
              </p>
            </div>
          </div>

          {(cashFlow?.streams ?? []).length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-2">Stream</th>
                    <th className="py-2 pr-2 text-right">Normalized</th>
                    <th className="py-2 text-right">Actual ({monthYear})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cashFlow?.streams.map((stream) => (
                    <tr key={stream.source_id}>
                      <td className="py-2 pr-2 font-medium text-slate-900">
                        {stream.name}
                        <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                          ({stream.projection_mode.replaceAll("_", " ")})
                        </span>
                      </td>
                      <td className="py-2 pr-2 text-right font-mono">
                        {formatCurrency(stream.normalized_monthly_net, currency)}
                      </td>
                      <td className="py-2 text-right font-mono">
                        {formatCurrency(stream.actual_month_total, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CollapsibleCard>

        <div
          data-help-title="Income & Cash-Flow Chart"
          data-help="Visual comparison of your normalized monthly income, actual recorded income, monthly expenses, and individual streams."
        >
          <BarChartCard
            title={`Income & Cash-Flow (${monthYear})`}
            currency={currency}
            data={cashFlowBars}
            emptyMessage="No income data yet."
          />
        </div>
      </div>

      {/* Recorded Entries for Selected Month */}
      {(paychecks.length > 0 || gigJobs.length > 0) && (
        <CollapsibleCard
          cardId="income-recorded-entries"
          title={`Recorded Income in ${monthYear} (${paychecks.length + gigJobs.length})`}
          bodyClassName="grid grid-cols-1 gap-6 lg:grid-cols-2"
        >
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Paychecks in {monthYear} ({paychecks.length})
            </h3>
            {paychecks.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No paychecks recorded in {monthYear}.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {paychecks.map((p) => {
                  const isEditing = editingPayId === p.id && payEditDraft !== null;
                  if (isEditing) {
                    return (
                      <li key={p.id} className="space-y-2 rounded-lg bg-slate-50 p-2.5 my-1">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                          <input
                            aria-label="Edit paycheck date"
                            type="date"
                            min={minDate}
                            max={maxDate}
                            value={payEditDraft.pay_date}
                            onChange={(e) =>
                              setPayEditDraft({ ...payEditDraft, pay_date: e.target.value })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <input
                            aria-label="Edit paycheck net amount"
                            type="number"
                            step="any"
                            min="0.01"
                            value={payEditDraft.net_amount}
                            onChange={(e) =>
                              setPayEditDraft({ ...payEditDraft, net_amount: e.target.value })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <input
                            aria-label="Edit paycheck gross amount"
                            type="number"
                            step="any"
                            min="0"
                            placeholder="Gross"
                            value={payEditDraft.gross_amount}
                            onChange={(e) =>
                              setPayEditDraft({ ...payEditDraft, gross_amount: e.target.value })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <input
                            aria-label="Edit paycheck hours"
                            type="number"
                            step="any"
                            min="0"
                            placeholder="Hours"
                            value={payEditDraft.hours_worked}
                            onChange={(e) =>
                              setPayEditDraft({ ...payEditDraft, hours_worked: e.target.value })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <select
                            aria-label="Edit paycheck target account"
                            value={payEditDraft.payment_account_id}
                            onChange={(e) =>
                              setPayEditDraft({
                                ...payEditDraft,
                                payment_account_id: e.target.value,
                              })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          >
                            <option value="">No target account</option>
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              if (!onUpdatePaycheck || !payEditDraft.net_amount) return;
                              const ok = await onUpdatePaycheck(p.id, {
                                pay_date: payEditDraft.pay_date,
                                net_amount: payEditDraft.net_amount,
                                gross_amount: payEditDraft.gross_amount || null,
                                hours_worked: payEditDraft.hours_worked || null,
                                payment_account_id: payEditDraft.payment_account_id || null,
                              });
                              if (ok) {
                                setEditingPayId(null);
                                setPayEditDraft(null);
                              }
                            }}
                            className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white"
                          >
                            Save Paycheck
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPayId(null);
                              setPayEditDraft(null);
                            }}
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      </li>
                    );
                  }
                  const payAccName = p.payment_account_id
                    ? accountNameById.get(p.payment_account_id)
                    : null;
                  return (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                      <span className="text-xs text-slate-600">
                        {p.pay_date}
                        {p.hours_worked ? ` • ${p.hours_worked} hrs` : ""}
                        {payAccName ? ` • → ${payAccName}` : ""}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900">
                          {formatCurrency(p.net_amount, currency)}
                        </span>
                        {onUpdatePaycheck && (
                          <button
                            type="button"
                            disabled={!isAuthenticated}
                            onClick={() => {
                              setEditingPayId(p.id);
                              setPayEditDraft({
                                pay_date: p.pay_date,
                                net_amount: p.net_amount,
                                gross_amount: p.gross_amount ?? "",
                                hours_worked: p.hours_worked ?? "",
                                payment_account_id: p.payment_account_id ?? "",
                              });
                            }}
                            className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50"
                          >
                            Edit
                          </button>
                        )}
                        {onDeletePaycheck && (
                          <button
                            type="button"
                            disabled={!isAuthenticated}
                            onClick={() => void onDeletePaycheck(p.id)}
                            className="rounded border border-red-200 px-2 py-0.5 text-xs text-red-700 hover:bg-red-50"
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
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Gig / Bit Work in {monthYear} ({gigJobs.length})
            </h3>
            {gigJobs.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No gig jobs recorded in {monthYear}.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 text-sm">
                {gigJobs.map((g) => {
                  const isEditing = editingGigId === g.id && gigEditDraft !== null;
                  if (isEditing) {
                    return (
                      <li key={g.id} className="space-y-2 rounded-lg bg-slate-50 p-2.5 my-1">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                          <input
                            aria-label="Edit gig label"
                            type="text"
                            value={gigEditDraft.label}
                            onChange={(e) =>
                              setGigEditDraft({ ...gigEditDraft, label: e.target.value })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <input
                            aria-label="Edit gig date"
                            type="date"
                            min={minDate}
                            max={maxDate}
                            value={gigEditDraft.job_date}
                            onChange={(e) =>
                              setGigEditDraft({ ...gigEditDraft, job_date: e.target.value })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <input
                            aria-label="Edit gig net amount"
                            type="number"
                            step="any"
                            min="0.01"
                            value={gigEditDraft.net_amount}
                            onChange={(e) =>
                              setGigEditDraft({ ...gigEditDraft, net_amount: e.target.value })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <input
                            aria-label="Edit gig hours"
                            type="number"
                            step="any"
                            min="0"
                            placeholder="Hours"
                            value={gigEditDraft.hours_worked}
                            onChange={(e) =>
                              setGigEditDraft({ ...gigEditDraft, hours_worked: e.target.value })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <select
                            aria-label="Edit gig target account"
                            value={gigEditDraft.payment_account_id}
                            onChange={(e) =>
                              setGigEditDraft({
                                ...gigEditDraft,
                                payment_account_id: e.target.value,
                              })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          >
                            <option value="">No target account</option>
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              if (!onUpdateGigJob || !gigEditDraft.net_amount) return;
                              const ok = await onUpdateGigJob(g.id, {
                                label: gigEditDraft.label.trim() || "Gig / Bit Work",
                                job_date: gigEditDraft.job_date,
                                net_amount: gigEditDraft.net_amount,
                                hours_worked: gigEditDraft.hours_worked || null,
                                payment_account_id: gigEditDraft.payment_account_id || null,
                              });
                              if (ok) {
                                setEditingGigId(null);
                                setGigEditDraft(null);
                              }
                            }}
                            className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white"
                          >
                            Save Gig
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGigId(null);
                              setGigEditDraft(null);
                            }}
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      </li>
                    );
                  }
                  const gigAccName = g.payment_account_id
                    ? accountNameById.get(g.payment_account_id)
                    : null;
                  return (
                    <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                      <span className="text-xs text-slate-700">
                        <strong>{g.label}</strong> ({g.job_date})
                        {gigAccName ? ` • → ${gigAccName}` : ""}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900">
                          {formatCurrency(g.base_currency_amount, currency)}
                        </span>
                        {onUpdateGigJob && (
                          <button
                            type="button"
                            disabled={!isAuthenticated}
                            onClick={() => {
                              setEditingGigId(g.id);
                              setGigEditDraft({
                                label: g.label,
                                job_date: g.job_date,
                                net_amount: g.net_amount,
                                hours_worked: g.hours_worked ?? "",
                                payment_account_id: g.payment_account_id ?? "",
                              });
                            }}
                            className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50"
                          >
                            Edit
                          </button>
                        )}
                        {onDeleteGigJob && (
                          <button
                            type="button"
                            disabled={!isAuthenticated}
                            onClick={() => void onDeleteGigJob(g.id)}
                            className="rounded border border-red-200 px-2 py-0.5 text-xs text-red-700 hover:bg-red-50"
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
          </div>
        </CollapsibleCard>
      )}

      {/* Manage Income Streams (Edit / Delete) */}
      {sources.length > 0 && (onUpdateSource || onDeleteSource) && (
        <CollapsibleCard
          cardId="income-configured-streams"
          headingAs="h3"
          title={`Configured Income Streams (${sources.length})`}
          titleClassName="text-sm font-semibold text-slate-900"
        >
          <ul className="divide-y divide-slate-100 text-xs">
            {sources.map((src) => {
              const isEditing = editingSourceId === src.id && sourceEditDraft !== null;
              if (isEditing) {
                return (
                  <li key={src.id} className="space-y-2 rounded-lg bg-slate-50 p-2.5 my-1">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                      <input
                        aria-label={`Edit name for ${src.name}`}
                        type="text"
                        value={sourceEditDraft.name}
                        onChange={(e) =>
                          setSourceEditDraft({ ...sourceEditDraft, name: e.target.value })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <select
                        aria-label={`Edit structure for ${src.name}`}
                        value={sourceEditDraft.pay_structure}
                        onChange={(e) =>
                          setSourceEditDraft({
                            ...sourceEditDraft,
                            pay_structure: e.target.value as PayStructure,
                          })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {PAY_STRUCTURES.map((item) => (
                          <option key={item.value} value={item.value}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label={`Edit mode for ${src.name}`}
                        value={sourceEditDraft.projection_mode}
                        onChange={(e) =>
                          setSourceEditDraft({
                            ...sourceEditDraft,
                            projection_mode: e.target.value as ProjectionMode,
                          })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {PROJECTION_MODES.map((item) => (
                          <option key={item.value} value={item.value}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label={`Edit fixed amount for ${src.name}`}
                        type="number"
                        step="any"
                        min="0"
                        placeholder="Fixed/mo"
                        value={sourceEditDraft.fixed_monthly_amount}
                        onChange={(e) =>
                          setSourceEditDraft({
                            ...sourceEditDraft,
                            fixed_monthly_amount: e.target.value,
                          })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <select
                        aria-label={`Edit target account for ${src.name}`}
                        value={sourceEditDraft.payment_account_id}
                        onChange={(e) =>
                          setSourceEditDraft({
                            ...sourceEditDraft,
                            payment_account_id: e.target.value,
                          })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="">No default account</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          if (!onUpdateSource || !sourceEditDraft.name.trim()) return;
                          const ok = await onUpdateSource(src.id, {
                            name: sourceEditDraft.name.trim(),
                            pay_structure: sourceEditDraft.pay_structure,
                            projection_mode: sourceEditDraft.projection_mode,
                            fixed_monthly_amount: sourceEditDraft.fixed_monthly_amount || null,
                            payment_account_id: sourceEditDraft.payment_account_id || null,
                          });
                          if (ok) {
                            setEditingSourceId(null);
                            setSourceEditDraft(null);
                          }
                        }}
                        className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white"
                      >
                        Save Stream
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSourceId(null);
                          setSourceEditDraft(null);
                        }}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </li>
                );
              }
              const srcAccName = src.payment_account_id
                ? accountNameById.get(src.payment_account_id)
                : null;
              return (
                <li key={src.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <span className="font-medium text-slate-900">{src.name}</span>
                    <span className="ml-2 text-slate-500">
                      {src.pay_structure.replaceAll("_", " ")} •{" "}
                      {src.projection_mode.replaceAll("_", " ")}
                      {src.fixed_monthly_amount
                        ? ` • ${formatCurrency(src.fixed_monthly_amount, currency)}/mo`
                        : ""}
                      {srcAccName ? ` • → ${srcAccName}` : ""}
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    {onUpdateSource && (
                      <button
                        type="button"
                        disabled={!isAuthenticated}
                        onClick={() => {
                          setEditingSourceId(src.id);
                          setSourceEditDraft({
                            name: src.name,
                            pay_structure: src.pay_structure,
                            fixed_monthly_amount: src.fixed_monthly_amount ?? "",
                            projection_mode: src.projection_mode,
                            payment_account_id: src.payment_account_id ?? "",
                          });
                        }}
                        className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50"
                      >
                        Edit
                      </button>
                    )}
                    {onDeleteSource && (
                      <button
                        type="button"
                        disabled={!isAuthenticated}
                        onClick={() => void onDeleteSource(src.id)}
                        className="rounded border border-red-200 px-2 py-0.5 text-xs text-red-700 hover:bg-red-50"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </CollapsibleCard>
      )}

      {/* Configure Custom Stream + Shortfall Forecaster */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CollapsibleCard
          cardId="income-add-stream"
          headingAs="h3"
          title="Add Income Stream"
          dataHelpTitle="Income Stream Configuration"
          dataHelp="Define recurring salaries, biweekly/weekly variable paychecks, hourly shifts, or gig streams, and choose how their monthly baseline is normalized."
        >
          <form onSubmit={(e) => void handleAddSource(e)} className="space-y-3">
          <label className="block text-xs font-medium text-slate-700">
            Stream Name *
            <AutocompleteInput
              aria-label="Income Source Name"
              required
              placeholder="e.g., Main Employer"
              value={sourceName}
              onChange={setSourceName}
              onFetchSuggestions={
                onFetchSuggestions
                  ? (q) => onFetchSuggestions("income_source_name", q)
                  : undefined
              }
              localSuggestions={sources.map((s) => s.name)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label
              data-help-title="Pay Structure"
              data-help={selectedStructureMeta?.hint ?? "Choose how this stream pays you."}
              className="text-xs font-medium text-slate-700"
            >
              Pay Structure
              <select
                aria-label="Pay Structure"
                value={payStructure}
                onChange={(e) => handlePayStructureChange(e.target.value as PayStructure)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {PAY_STRUCTURES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label
              data-help-title="Projection Mode"
              data-help={selectedModeMeta?.help ?? "Controls how historical entries are normalized into a monthly baseline."}
              className="text-xs font-medium text-slate-700"
            >
              Projection Mode
              <select
                aria-label="Projection Mode"
                value={projectionMode}
                onChange={(e) => setProjectionMode(e.target.value as ProjectionMode)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {PROJECTION_MODES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {payStructure === "fixed_monthly" && (
              <label className="text-xs font-medium text-slate-700">
                Fixed Monthly ({currency}) *
                <input
                  aria-label="Fixed Monthly Amount"
                  type="number"
                  step="any"
                  min="0"
                  required
                  placeholder="4000.00"
                  value={fixedMonthly}
                  onChange={(e) => setFixedMonthly(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            )}
            {(payStructure === "hourly_variable" || projectionMode === "hourly_extrapolation") && (
              <label className="text-xs font-medium text-slate-700">
                Target Hours / Week
                <input
                  aria-label="Target Weekly Hours"
                  type="number"
                  step="any"
                  min="0"
                  placeholder="25"
                  value={targetHours}
                  onChange={(e) => setTargetHours(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            )}
            <label className="text-xs font-medium text-slate-700">
              Lookback Window (days)
              <input
                aria-label="Lookback Days"
                type="number"
                min="7"
                max="365"
                value={lookbackDays}
                onChange={(e) => setLookbackDays(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Default Target Account (optional)
              <select
                aria-label="Source Target Account"
                value={sourceAccountId}
                onChange={(e) => setSourceAccountId(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">No default account</option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatAccountOption(a)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button
            type="submit"
            disabled={!isAuthenticated}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Add Income Source
          </button>
        </form>
        </CollapsibleCard>

        <CollapsibleCard
          cardId="income-shortfall-forecaster"
          headingAs="h3"
          title="Shortfall Forecaster"
          dataHelpTitle="Schedule Shortfall Forecaster"
          dataHelp="Multiplies your upcoming scheduled hours by your historical effective hourly take-home rate to warn you early if weekly pay will fall short of weekly expenses."
        >
          <form onSubmit={(e) => void handleRunForecast(e)} className="space-y-3">
          <select
            aria-label="Forecast Income Source"
            value={resolvedForecastSource}
            onChange={(e) => setForecastSourceId(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {sources.length === 0 && <option value="">Add an income source first</option>}
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-slate-700">
              Scheduled Weekly Hours
              <input
                aria-label="Scheduled Weekly Hours"
                type="number"
                step="any"
                min="0"
                required
                value={scheduledHours}
                onChange={(e) => setScheduledHours(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Weekly Expense Baseline ({currency})
              <input
                aria-label="Weekly Expense Baseline"
                type="number"
                step="any"
                min="0"
                required
                value={weeklyBaseline}
                onChange={(e) => setWeeklyBaseline(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={!isAuthenticated || !resolvedForecastSource}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            Forecast Shortfall
          </button>

          {shortfallForecast && (
            <div
              className={`rounded-lg border p-3 text-sm ${
                shortfallForecast.has_shortfall
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-emerald-200 bg-emerald-50 text-emerald-900"
              }`}
            >
              <p className="font-semibold">
                {shortfallForecast.has_shortfall
                  ? `Projected Weekly Shortfall: ${formatCurrency(shortfallForecast.weekly_surplus_or_shortfall, currency)}`
                  : `Projected Weekly Surplus: ${formatCurrency(shortfallForecast.weekly_surplus_or_shortfall, currency)}`}
              </p>
              <p className="mt-1 text-xs">
                Effective rate:{" "}
                {formatCurrency(shortfallForecast.effective_hourly_take_home_rate, currency)}/hr •
                Weekly pay: {formatCurrency(shortfallForecast.projected_weekly_pay, currency)} •
                Monthly pay: {formatCurrency(shortfallForecast.projected_monthly_pay, currency)}
              </p>
            </div>
          )}
        </form>
        </CollapsibleCard>
      </div>
    </div>
  );
}
