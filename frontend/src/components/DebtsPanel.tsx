"use client";
/**
 * Purpose: Dedicated Debts & Credit Cards management page for adding, editing, paying down, and charting unsecured debts.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/DebtsPanel.test.tsx
 * Invariants: Allows planned payments below minimum (with non-blocking warning); never clears forms on error; uses step="any".
 */

import { useEffect, useState, type FormEvent } from "react";
import { formatCurrency, getAllowedDateBounds } from "../lib/format";
import type {
  AmortizationSchedule,
  CreditBureau,
  CreditScoreCreate,
  CreditScoreRead,
  CreditScoreUpdate,
  DebtCreate,
  DebtInterestCreate,
  DebtPaymentCreate,
  DebtRead,
  DebtStatus,
  DebtType,
  DebtUpdate,
  PaymentAccountRead,
  PaymentMethod,
  SuggestionField,
  SuggestionItem,
  TransactionRead,
} from "../types/api";
import { AutocompleteInput } from "./AutocompleteInput";
import { CollapsibleCard } from "./CollapsibleCard";
import { BarChartCard, LineChartCard } from "./ProgressCharts";

export interface DebtsPanelProps {
  currency: string;
  monthYear: string;
  isAuthenticated: boolean;
  debts: DebtRead[];
  accounts?: PaymentAccountRead[];
  amortization: AmortizationSchedule | null;
  recentPayments: TransactionRead[];
  recentInterestCharges?: TransactionRead[];
  debtTransactions?: TransactionRead[];
  creditScores?: CreditScoreRead[];
  onCreateDebt: (payload: DebtCreate) => Promise<boolean>;
  onUpdateDebt: (debtId: string, payload: DebtUpdate) => Promise<boolean>;
  onRecordPayment: (debtId: string, payload: DebtPaymentCreate) => Promise<boolean>;
  onAddInterest: (debtId: string, payload: DebtInterestCreate) => Promise<boolean>;
  onDeleteDebt: (debtId: string) => Promise<boolean>;
  onCreateCreditScore?: (payload: CreditScoreCreate) => Promise<boolean>;
  onUpdateCreditScore?: (entryId: string, payload: CreditScoreUpdate) => Promise<boolean>;
  onDeleteCreditScore?: (entryId: string) => Promise<boolean>;
  onFetchSuggestions?: (field: SuggestionField, query: string) => Promise<SuggestionItem[]>;
}

const CREDIT_BUREAUS: Array<{ value: CreditBureau; label: string }> = [
  { value: "equifax", label: "Equifax" },
  { value: "transunion", label: "TransUnion" },
  { value: "experian", label: "Experian" },
  { value: "other", label: "Other" },
];

function creditScoreBand(score: number): { label: string; className: string } {
  if (score >= 760) return { label: "Excellent", className: "bg-emerald-50 text-emerald-700" };
  if (score >= 725) return { label: "Very Good", className: "bg-teal-50 text-teal-700" };
  if (score >= 660) return { label: "Good", className: "bg-indigo-50 text-indigo-700" };
  if (score >= 560) return { label: "Fair", className: "bg-amber-50 text-amber-800" };
  return { label: "Poor", className: "bg-red-50 text-red-700" };
}

const DEBT_TYPES: Array<{ value: DebtType; label: string }> = [
  { value: "credit_card", label: "Credit Card" },
  { value: "line_of_credit", label: "Line of Credit" },
  { value: "personal_loan", label: "Personal Loan" },
  { value: "medical", label: "Medical Debt" },
  { value: "tax", label: "Tax Payment Plan" },
  { value: "other", label: "Other" },
];

interface EditDraft {
  creditor_name: string;
  debt_type: DebtType;
  balance: string;
  apr: string;
  min_payment: string;
  planned_payment: string;
  status: DebtStatus;
}

export function DebtsPanel({
  currency,
  monthYear,
  isAuthenticated,
  debts,
  accounts = [],
  amortization,
  recentPayments,
  recentInterestCharges = [],
  debtTransactions,
  creditScores = [],
  onCreateDebt,
  onUpdateDebt,
  onRecordPayment,
  onAddInterest,
  onDeleteDebt,
  onCreateCreditScore,
  onUpdateCreditScore,
  onDeleteCreditScore,
  onFetchSuggestions,
}: DebtsPanelProps) {
  const defaultDate = `${monthYear}-15`;
  const { minDate, maxDate } = getAllowedDateBounds();

  // Add debt form (only creditor + balance strictly required)
  const [creditor, setCreditor] = useState("");
  const [debtType, setDebtType] = useState<DebtType>("credit_card");
  const [balance, setBalance] = useState("");
  const [apr, setApr] = useState("");
  const [minPayment, setMinPayment] = useState("");
  const [plannedPayment, setPlannedPayment] = useState("");

  // Edit, payment, & interest states per debt
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});
  const [payDates, setPayDates] = useState<Record<string, string>>({});
  const [payMethods, setPayMethods] = useState<Record<string, PaymentMethod>>({});
  const [payAccounts, setPayAccounts] = useState<Record<string, string>>({});
  const [payNotes, setPayNotes] = useState<Record<string, string>>({});
  const [interestAmounts, setInterestAmounts] = useState<Record<string, string>>({});
  const [interestDates, setInterestDates] = useState<Record<string, string>>({});
  const [interestNotes, setInterestNotes] = useState<Record<string, string>>({});
  const [activityDebtFilter, setActivityDebtFilter] = useState<string>("all");
  const [activityKindFilter, setActivityKindFilter] = useState<
    "all" | "debt_payment" | "expense" | "debt_interest"
  >("all");

  // Credit score tracking states
  const todayIso = new Date().toISOString().slice(0, 10);
  const [csScore, setCsScore] = useState("");
  const [csBureau, setCsBureau] = useState<CreditBureau>("equifax");
  const [csDate, setCsDate] = useState(todayIso);
  const [csNotes, setCsNotes] = useState("");
  const [csBureauFilter, setCsBureauFilter] = useState<"all" | CreditBureau>("all");
  const [editingScoreId, setEditingScoreId] = useState<string | null>(null);
  const [scoreEditDraft, setScoreEditDraft] = useState<{
    recorded_date: string;
    score: string;
    bureau: CreditBureau;
    notes: string;
  } | null>(null);

  useEffect(() => {
    setPayDates({});
    setInterestDates({});
  }, [monthYear]);

  const activeDebts = debts.filter((d) => d.status === "active");
  const totalBalance = activeDebts.reduce((acc, d) => acc + Number(d.balance), 0);
  const totalMin = activeDebts.reduce((acc, d) => acc + Number(d.min_payment), 0);
  const totalPlanned = activeDebts.reduce((acc, d) => acc + Number(d.planned_payment), 0);
  const paidOffCount = debts.filter((d) => d.status === "paid_off").length;

  const isPlannedBelowMin =
    minPayment !== "" &&
    plannedPayment !== "" &&
    Number(plannedPayment) < Number(minPayment);

  async function handleAddDebt(e: FormEvent): Promise<void> {
    e.preventDefault();
    const ok = await onCreateDebt({
      creditor_name: creditor.trim(),
      debt_type: debtType,
      balance: balance || "0.00",
      apr: apr === "" ? "0.00" : apr,
      min_payment: minPayment === "" ? "0.00" : minPayment,
      planned_payment: plannedPayment === "" ? (minPayment || "0.00") : plannedPayment,
    });
    if (ok) {
      setCreditor("");
      setBalance("");
      setApr("");
      setMinPayment("");
      setPlannedPayment("");
    }
  }

  function startEdit(debt: DebtRead): void {
    setEditingId(debt.id);
    setEditDraft({
      creditor_name: debt.creditor_name,
      debt_type: debt.debt_type,
      balance: debt.balance,
      apr: debt.apr,
      min_payment: debt.min_payment,
      planned_payment: debt.planned_payment,
      status: debt.status,
    });
  }

  async function handleSaveEdit(debtId: string): Promise<void> {
    if (!editDraft) return;
    const ok = await onUpdateDebt(debtId, {
      creditor_name: editDraft.creditor_name.trim(),
      debt_type: editDraft.debt_type,
      balance: editDraft.balance,
      apr: editDraft.apr === "" ? "0.00" : editDraft.apr,
      min_payment: editDraft.min_payment === "" ? "0.00" : editDraft.min_payment,
      planned_payment: editDraft.planned_payment === "" ? "0.00" : editDraft.planned_payment,
      status: editDraft.status,
    });
    if (ok) {
      setEditingId(null);
      setEditDraft(null);
    }
  }

  async function handlePayment(debtId: string): Promise<void> {
    const amount = payAmounts[debtId];
    if (!amount || Number(amount) <= 0) return;
    const ok = await onRecordPayment(debtId, {
      amount,
      payment_date: payDates[debtId] || defaultDate,
      payment_method: payMethods[debtId] || "bank_transfer",
      payment_account_id: payAccounts[debtId] || null,
      notes: payNotes[debtId] || "",
    });
    if (ok) {
      setPayAmounts((prev) => ({ ...prev, [debtId]: "" }));
      setPayNotes((prev) => ({ ...prev, [debtId]: "" }));
    }
  }

  async function handleAddInterest(debtId: string): Promise<void> {
    const rawAmount = interestAmounts[debtId]?.trim() ?? "";
    const ok = await onAddInterest(debtId, {
      amount: rawAmount !== "" ? rawAmount : null,
      charge_date: interestDates[debtId] || defaultDate,
      notes: interestNotes[debtId] || "",
    });
    if (ok) {
      setInterestAmounts((prev) => ({ ...prev, [debtId]: "" }));
      setInterestNotes((prev) => ({ ...prev, [debtId]: "" }));
    }
  }

  async function handleAddCreditScore(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!onCreateCreditScore || !csScore) return;
    const numericScore = Number(csScore);
    if (!Number.isInteger(numericScore) || numericScore < 300 || numericScore > 900) return;
    const ok = await onCreateCreditScore({
      recorded_date: csDate || todayIso,
      score: numericScore,
      bureau: csBureau,
      notes: csNotes.trim(),
    });
    if (ok) {
      setCsScore("");
      setCsNotes("");
    }
  }

  const filteredScores =
    csBureauFilter === "all"
      ? creditScores
      : creditScores.filter((s) => s.bureau === csBureauFilter);
  const latestScore = filteredScores[0] ?? null;
  const previousScore = filteredScores[1] ?? null;
  const scoreDelta =
    latestScore && previousScore ? latestScore.score - previousScore.score : null;
  const highScore =
    filteredScores.length > 0 ? Math.max(...filteredScores.map((s) => s.score)) : null;
  const lowScore =
    filteredScores.length > 0 ? Math.min(...filteredScores.map((s) => s.score)) : null;
  const creditScorePoints = [...filteredScores]
    .sort((a, b) => a.recorded_date.localeCompare(b.recorded_date))
    .map((entry) => ({
      label: entry.recorded_date.slice(0, 7),
      value: entry.score,
    }));

  const balanceBars = activeDebts.map((d) => ({
    label: d.creditor_name,
    value: Number(d.balance),
    sublabel: `${d.apr}% APR`,
    tone: Number(d.apr) >= 18 ? ("danger" as const) : ("primary" as const),
  }));

  const debtById = new Map(debts.map((d) => [d.id, d]));
  const debtByAccountId = new Map(
    debts.filter((d) => d.payment_account_id).map((d) => [d.payment_account_id!, d]),
  );

  function resolveTxKind(tx: TransactionRead): "debt_payment" | "debt_interest" | "expense" {
    if (tx.transaction_kind === "debt_payment" || tx.notes.startsWith("debt_id:")) {
      return "debt_payment";
    }
    if (tx.transaction_kind === "debt_interest" || tx.notes.startsWith("debt_interest:")) {
      return "debt_interest";
    }
    return "expense";
  }

  function resolveTxDebtId(tx: TransactionRead): string | null {
    if (tx.debt_id) return tx.debt_id;
    if (tx.notes.startsWith("debt_id:")) {
      return tx.notes.slice("debt_id:".length).split("|")[0]?.trim() || null;
    }
    if (tx.notes.startsWith("debt_interest:")) {
      return tx.notes.slice("debt_interest:".length).split("|")[0]?.trim() || null;
    }
    if (tx.payment_account_id && debtByAccountId.has(tx.payment_account_id)) {
      return debtByAccountId.get(tx.payment_account_id)!.id;
    }
    return null;
  }

  const allDebtActivity: TransactionRead[] = (() => {
    const source =
      debtTransactions && debtTransactions.length > 0
        ? debtTransactions
        : [...recentPayments, ...recentInterestCharges];
    const seen = new Set<string>();
    const deduped: TransactionRead[] = [];
    for (const tx of source) {
      if (!seen.has(tx.id)) {
        seen.add(tx.id);
        deduped.push(tx);
      }
    }
    return deduped.sort((a, b) => b.date.localeCompare(a.date));
  })();

  const filteredActivity = allDebtActivity.filter((tx) => {
    const kind = resolveTxKind(tx);
    if (activityKindFilter !== "all" && kind !== activityKindFilter) return false;
    if (activityDebtFilter !== "all" && resolveTxDebtId(tx) !== activityDebtFilter) return false;
    return true;
  });

  const activityTotals = filteredActivity.reduce(
    (acc, tx) => {
      const amt = Number(tx.amount) || 0;
      const kind = resolveTxKind(tx);
      if (kind === "debt_payment") acc.payments += amt;
      else if (kind === "debt_interest") acc.interest += amt;
      else acc.charges += amt;
      return acc;
    },
    { payments: 0, charges: 0, interest: 0 },
  );

  const payoffPoints = (amortization?.schedule ?? [])
    .filter((_, idx, arr) => arr.length <= 24 || idx % Math.ceil(arr.length / 24) === 0 || idx === arr.length - 1)
    .map((step) => ({
      label: step.payment_date.slice(0, 7),
      value: Number(step.remaining_balance),
    }));

  return (
    <div data-component="debts-panel" className="space-y-6">
      {/* Top KPI summary */}
      <CollapsibleCard
        cardId="debts-kpi-summary"
        title="Debt Portfolio Summary"
        bodyClassName="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <div
          data-help-title="Total Active Debt"
          data-help="Sum of current balances across all active unsecured debts (credit cards, lines of credit, loans, medical, and tax plans)."
        >
          <p className="text-xs text-slate-500">Total Active Debt</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {formatCurrency(totalBalance.toFixed(2), currency)}
          </p>
        </div>
        <div
          data-help-title="Combined Minimums"
          data-help="Total monthly minimum payments required by creditors across all active debts."
        >
          <p className="text-xs text-slate-500">Combined Minimums</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {formatCurrency(totalMin.toFixed(2), currency)}/mo
          </p>
        </div>
        <div
          data-help-title="Combined Planned"
          data-help="Total monthly amount you currently plan to pay toward active debts. Used as the default budget in payoff projections."
        >
          <p className="text-xs text-slate-500">Combined Planned</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {formatCurrency(totalPlanned.toFixed(2), currency)}/mo
          </p>
        </div>
        <div
          data-help-title="Accounts Paid Off"
          data-help="Count of debt accounts that have reached $0.00 balance and been marked paid_off."
        >
          <p className="text-xs text-slate-500">Accounts Paid Off</p>
          <p className="mt-1 text-lg font-bold text-emerald-700">
            {paidOffCount} / {debts.length}
          </p>
        </div>
      </CollapsibleCard>

      {/* Progress Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div
          data-help-title="Active Debt Balances"
          data-help="Compares current balances across active accounts. Accounts with 18%+ APR are highlighted in red."
        >
          <BarChartCard
            title="Active Debt Balances by Account"
            currency={currency}
            data={balanceBars}
            emptyMessage="No active debt accounts yet."
          />
        </div>
        <div
          data-help-title="Projected Payoff Curve"
          data-help="Plots remaining total debt over time based on your planned monthly payments and APRs. Requires planned payments exceeding monthly interest."
        >
          <LineChartCard
            title="Projected Total Debt Payoff Curve"
            subtitle={
              amortization
                ? `Debt-free ${amortization.debt_free_date} (${amortization.months_to_payoff} mo)`
                : undefined
            }
            currency={currency}
            primaryLabel="Remaining Balance"
            points={payoffPoints}
            emptyMessage="No payoff trajectory yet."
          />
        </div>
      </div>

      {/* Debt Accounts List with inline Edit + Record Payment */}
      <CollapsibleCard
        cardId="debts-accounts-list"
        className="sm:p-6"
        bodyClassName="space-y-4"
        title={`Your Debt Accounts (${debts.length})`}
        titleClassName="text-lg font-semibold text-slate-900"
        dataHelpTitle="Your Debt Accounts"
        dataHelp="Edit balances/APRs inline, record payments (automatically lowering the debt balance and any linked bank account), or post monthly interest charges (leave blank to auto-calculate balance × APR ÷ 12)."
      >
        {debts.length === 0 ? (
          <p className="text-sm text-slate-500">
            {isAuthenticated
              ? "No debt accounts recorded yet."
              : "Sign in to track credit cards, lines of credit, and debt payments."}
          </p>
        ) : (
          <div className="space-y-4">
            {debts.map((debt) => {
              const isEditing = editingId === debt.id && editDraft !== null;
              const belowMin = Number(debt.planned_payment) < Number(debt.min_payment);
              return (
                <article
                  key={debt.id}
                  className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
                >
                  {isEditing ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          aria-label={`Edit creditor for ${debt.creditor_name}`}
                          type="text"
                          value={editDraft.creditor_name}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, creditor_name: e.target.value })
                          }
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                        <select
                          aria-label={`Edit type for ${debt.creditor_name}`}
                          value={editDraft.debt_type}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, debt_type: e.target.value as DebtType })
                          }
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        >
                          {DEBT_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`Edit status for ${debt.creditor_name}`}
                          value={editDraft.status}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, status: e.target.value as DebtStatus })
                          }
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        >
                          <option value="active">Active</option>
                          <option value="paid_off">Paid Off</option>
                          <option value="closed">Closed</option>
                        </select>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <label className="text-xs text-slate-600">
                          Balance
                          <input
                            aria-label={`Edit balance for ${debt.creditor_name}`}
                            type="number"
                            step="any"
                            min="0"
                            value={editDraft.balance}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, balance: e.target.value })
                            }
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                          />
                        </label>
                        <label className="text-xs text-slate-600">
                          APR %
                          <input
                            aria-label={`Edit APR for ${debt.creditor_name}`}
                            type="number"
                            step="any"
                            min="0"
                            max="100"
                            value={editDraft.apr}
                            onChange={(e) => setEditDraft({ ...editDraft, apr: e.target.value })}
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                          />
                        </label>
                        <label className="text-xs text-slate-600">
                          Min Payment
                          <input
                            aria-label={`Edit min payment for ${debt.creditor_name}`}
                            type="number"
                            step="any"
                            min="0"
                            value={editDraft.min_payment}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, min_payment: e.target.value })
                            }
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                          />
                        </label>
                        <label className="text-xs text-slate-600">
                          Planned Payment
                          <input
                            aria-label={`Edit planned payment for ${debt.creditor_name}`}
                            type="number"
                            step="any"
                            min="0"
                            value={editDraft.planned_payment}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, planned_payment: e.target.value })
                            }
                            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                          />
                        </label>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(debt.id)}
                          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                        >
                          Save Changes
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setEditDraft(null);
                          }}
                          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-semibold text-slate-900">
                              {debt.creditor_name}
                            </h3>
                            <span className="rounded bg-white px-2 py-0.5 text-xs text-slate-600">
                              {debt.debt_type.replaceAll("_", " ")}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                                debt.status === "paid_off"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {debt.status}
                            </span>
                            {debt.payment_account_id && (
                              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                                Synced with Accounts
                              </span>
                            )}
                            {belowMin && debt.status === "active" && (
                              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
                                Planned below minimum
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-slate-600">
                            Balance:{" "}
                            <strong className="font-mono text-slate-900">
                              {formatCurrency(debt.balance, currency)}
                            </strong>{" "}
                            • APR: <strong className="font-mono">{debt.apr}%</strong> • Min:{" "}
                            <strong className="font-mono">
                              {formatCurrency(debt.min_payment, currency)}
                            </strong>{" "}
                            • Planned:{" "}
                            <strong className="font-mono">
                              {formatCurrency(debt.planned_payment, currency)}
                            </strong>
                          </p>
                          {debt.status === "active" && (
                            <p className="mt-1 text-[11px] text-slate-500">
                              {(() => {
                                const estInt = (Number(debt.balance) * Number(debt.apr)) / 100 / 12;
                                const principalDelta = Number(debt.planned_payment) - estInt;
                                return principalDelta > 0
                                  ? `Est. monthly interest: ${formatCurrency(estInt.toFixed(2), currency)} → planned payment cuts principal by ~${formatCurrency(principalDelta.toFixed(2), currency)}/mo.`
                                  : `Est. monthly interest: ${formatCurrency(estInt.toFixed(2), currency)} — planned payment does not reduce principal yet.`;
                              })()}
                            </p>
                          )}
                        </div>

                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => startEdit(debt)}
                            className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteDebt(debt.id)}
                            className="rounded-md border border-red-200 bg-white px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            Delete
                          </button>
                        </div>
                      </div>

                      {debt.status === "active" && (
                        <div className="space-y-3 border-t border-slate-200 pt-3">
                          <div className="flex flex-wrap items-end gap-2">
                            <label className="text-xs text-slate-600">
                              Payment Amount
                              <input
                                aria-label={`Payment amount for ${debt.creditor_name}`}
                                type="number"
                                step="any"
                                min="0.01"
                                placeholder={debt.planned_payment || "50.00"}
                                value={payAmounts[debt.id] ?? ""}
                                onChange={(e) =>
                                  setPayAmounts((prev) => ({ ...prev, [debt.id]: e.target.value }))
                                }
                                className="mt-1 block w-32 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="text-xs text-slate-600">
                              Date
                              <input
                                aria-label={`Payment date for ${debt.creditor_name}`}
                                type="date"
                                min={minDate}
                                max={maxDate}
                                value={payDates[debt.id] ?? defaultDate}
                                onChange={(e) =>
                                  setPayDates((prev) => ({ ...prev, [debt.id]: e.target.value }))
                                }
                                className="mt-1 block rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="text-xs text-slate-600">
                              Method
                              <select
                                aria-label={`Payment method for ${debt.creditor_name}`}
                                value={payMethods[debt.id] ?? "bank_transfer"}
                                onChange={(e) =>
                                  setPayMethods((prev) => ({
                                    ...prev,
                                    [debt.id]: e.target.value as PaymentMethod,
                                  }))
                                }
                                className="mt-1 block rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                              >
                                <option value="bank_transfer">Bank Transfer</option>
                                <option value="e_transfer">Interac e-Transfer</option>
                                <option value="debit">Debit</option>
                                <option value="cash">Cash</option>
                                <option value="cheque">Cheque</option>
                                <option value="other">Other</option>
                              </select>
                            </label>
                            {accounts.length > 0 && (
                              <label className="text-xs text-slate-600">
                                From Account
                                <select
                                  aria-label={`Payment account for ${debt.creditor_name}`}
                                  value={payAccounts[debt.id] ?? ""}
                                  onChange={(e) =>
                                    setPayAccounts((prev) => ({
                                      ...prev,
                                      [debt.id]: e.target.value,
                                    }))
                                  }
                                  className="mt-1 block rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                                >
                                  <option value="">None</option>
                                  {accounts
                                    .filter((a) => a.is_active)
                                    .map((a) => (
                                      <option key={a.id} value={a.id}>
                                        {a.name}
                                      </option>
                                    ))}
                                </select>
                              </label>
                            )}
                            <label className="min-w-[140px] flex-1 text-xs text-slate-600">
                              Note (optional)
                              <input
                                aria-label={`Payment note for ${debt.creditor_name}`}
                                type="text"
                                placeholder="Confirmation # or note"
                                value={payNotes[debt.id] ?? ""}
                                onChange={(e) =>
                                  setPayNotes((prev) => ({ ...prev, [debt.id]: e.target.value }))
                                }
                                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setPayAmounts((prev) => ({
                                  ...prev,
                                  [debt.id]: debt.planned_payment,
                                }))
                              }
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Use Planned
                            </button>
                            <button
                              type="button"
                              onClick={() => void handlePayment(debt.id)}
                              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                            >
                              Record Payment
                            </button>
                          </div>

                          <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-2.5">
                            <label className="text-xs text-slate-600">
                              Add Interest (blank = est.{" "}
                              {formatCurrency(
                                ((Number(debt.balance) * Number(debt.apr)) / 100 / 12).toFixed(2),
                                currency,
                              )}
                              )
                              <input
                                aria-label={`Interest amount for ${debt.creditor_name}`}
                                type="number"
                                step="any"
                                min="0.01"
                                placeholder={(
                                  (Number(debt.balance) * Number(debt.apr)) /
                                  100 /
                                  12
                                ).toFixed(2)}
                                value={interestAmounts[debt.id] ?? ""}
                                onChange={(e) =>
                                  setInterestAmounts((prev) => ({
                                    ...prev,
                                    [debt.id]: e.target.value,
                                  }))
                                }
                                className="mt-1 block w-36 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="text-xs text-slate-600">
                              Charge Date
                              <input
                                aria-label={`Interest date for ${debt.creditor_name}`}
                                type="date"
                                min={minDate}
                                max={maxDate}
                                value={interestDates[debt.id] ?? defaultDate}
                                onChange={(e) =>
                                  setInterestDates((prev) => ({
                                    ...prev,
                                    [debt.id]: e.target.value,
                                  }))
                                }
                                className="mt-1 block rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <label className="min-w-[140px] flex-1 text-xs text-slate-600">
                              Interest Note (optional)
                              <input
                                aria-label={`Interest note for ${debt.creditor_name}`}
                                type="text"
                                placeholder="Monthly statement interest"
                                value={interestNotes[debt.id] ?? ""}
                                onChange={(e) =>
                                  setInterestNotes((prev) => ({
                                    ...prev,
                                    [debt.id]: e.target.value,
                                  }))
                                }
                                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() => void handleAddInterest(debt.id)}
                              className="rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-500"
                            >
                              Add Interest
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </CollapsibleCard>

      {/* Credit Score Tracking */}
      <CollapsibleCard
        cardId="debts-credit-score-tracking"
        dataComponent="credit-score-section"
        dataHelpTitle="Credit Score Tracking"
        dataHelp="Log credit score readings over time across Equifax, TransUnion, Experian, or other providers to track your recovery trajectory as debts are paid down."
        className="sm:p-6"
        bodyClassName="space-y-4"
        title="Credit Score Tracking"
        titleClassName="text-lg font-semibold text-slate-900"
        headerActions={
          <select
            aria-label="Filter Credit Scores by Bureau"
            value={csBureauFilter}
            onChange={(e) => setCsBureauFilter(e.target.value as "all" | CreditBureau)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
          >
            <option value="all">All Bureaus ({creditScores.length})</option>
            {CREDIT_BUREAUS.map((b) => (
              <option key={b.value} value={b.value}>
                {b.label}
              </option>
            ))}
          </select>
        }
      >

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Latest Score</p>
            <div className="mt-1 flex items-center gap-2">
              <span className="font-mono text-lg font-bold text-slate-900">
                {latestScore ? latestScore.score : "—"}
              </span>
              {latestScore && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    creditScoreBand(latestScore.score).className
                  }`}
                >
                  {creditScoreBand(latestScore.score).label}
                </span>
              )}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Change vs Previous</p>
            <p
              className={`mt-1 font-mono text-lg font-bold ${
                scoreDelta === null
                  ? "text-slate-400"
                  : scoreDelta > 0
                    ? "text-emerald-700"
                    : scoreDelta < 0
                      ? "text-red-700"
                      : "text-slate-700"
              }`}
            >
              {scoreDelta === null
                ? "—"
                : `${scoreDelta > 0 ? "+" : ""}${scoreDelta} pts`}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Highest / Lowest</p>
            <p className="mt-1 font-mono text-base font-bold text-slate-900">
              {highScore !== null && lowScore !== null ? `${highScore} / ${lowScore}` : "—"}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">Readings Logged</p>
            <p className="mt-1 text-lg font-bold text-slate-900">{filteredScores.length}</p>
          </div>
        </div>

        {/* Log Credit Score Form */}
        {onCreateCreditScore && (
          <form
            onSubmit={(e) => void handleAddCreditScore(e)}
            className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-5"
          >
            <input
              aria-label="Credit Score Value"
              type="number"
              min="300"
              max="900"
              step="1"
              required
              placeholder="Score (300–900) *"
              value={csScore}
              onChange={(e) => setCsScore(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <select
              aria-label="Credit Bureau"
              value={csBureau}
              onChange={(e) => setCsBureau(e.target.value as CreditBureau)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {CREDIT_BUREAUS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
            <input
              aria-label="Credit Score Date"
              type="date"
              min={minDate}
              max={maxDate}
              required
              value={csDate}
              onChange={(e) => setCsDate(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              aria-label="Credit Score Notes"
              type="text"
              placeholder="Notes (optional)"
              value={csNotes}
              onChange={(e) => setCsNotes(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={!isAuthenticated}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Log Credit Score
            </button>
          </form>
        )}

        {/* Score History Trend Chart */}
        {creditScorePoints.length > 0 && (
          <LineChartCard
            title="Credit Score History"
            primaryLabel="Credit Score"
            points={creditScorePoints}
            valueFormatter={(v) => `${Math.round(v)} pts`}
            emptyMessage="Log credit score readings above to track your trend."
          />
        )}

        {/* History List with Inline Edit & Delete */}
        {filteredScores.length === 0 ? (
          <p className="text-sm text-slate-500">
            {isAuthenticated
              ? "No credit score readings logged yet. Record your current score above to start tracking progress."
              : "Sign in to record and track your credit score history."}
          </p>
        ) : (
          <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto text-sm">
            {filteredScores.map((entry) => {
              const isEditingScore = editingScoreId === entry.id && scoreEditDraft !== null;
              const band = creditScoreBand(entry.score);
              if (isEditingScore) {
                return (
                  <li key={entry.id} className="space-y-2 rounded-lg bg-slate-50 p-2.5 my-1 text-xs">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <input
                        aria-label="Edit credit score value"
                        type="number"
                        min="300"
                        max="900"
                        step="1"
                        value={scoreEditDraft.score}
                        onChange={(e) =>
                          setScoreEditDraft({ ...scoreEditDraft, score: e.target.value })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <select
                        aria-label="Edit credit bureau"
                        value={scoreEditDraft.bureau}
                        onChange={(e) =>
                          setScoreEditDraft({
                            ...scoreEditDraft,
                            bureau: e.target.value as CreditBureau,
                          })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      >
                        {CREDIT_BUREAUS.map((b) => (
                          <option key={b.value} value={b.value}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label="Edit credit score date"
                        type="date"
                        min={minDate}
                        max={maxDate}
                        value={scoreEditDraft.recorded_date}
                        onChange={(e) =>
                          setScoreEditDraft({ ...scoreEditDraft, recorded_date: e.target.value })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <input
                        aria-label="Edit credit score notes"
                        type="text"
                        placeholder="Notes"
                        value={scoreEditDraft.notes}
                        onChange={(e) =>
                          setScoreEditDraft({ ...scoreEditDraft, notes: e.target.value })
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1"
                      />
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          if (!onUpdateCreditScore) return;
                          const num = Number(scoreEditDraft.score);
                          if (!Number.isInteger(num) || num < 300 || num > 900) return;
                          const ok = await onUpdateCreditScore(entry.id, {
                            recorded_date: scoreEditDraft.recorded_date,
                            score: num,
                            bureau: scoreEditDraft.bureau,
                            notes: scoreEditDraft.notes.trim(),
                          });
                          if (ok) {
                            setEditingScoreId(null);
                            setScoreEditDraft(null);
                          }
                        }}
                        className="rounded bg-slate-900 px-2.5 py-1 font-medium text-white"
                      >
                        Save Score
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingScoreId(null);
                          setScoreEditDraft(null);
                        }}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </li>
                );
              }
              return (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-bold text-slate-900">
                      {entry.score}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${band.className}`}
                    >
                      {band.label}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs capitalize text-slate-600">
                      {entry.bureau}
                    </span>
                    <span className="text-xs text-slate-500">{entry.recorded_date}</span>
                    {entry.notes && (
                      <span className="text-xs text-slate-500">• {entry.notes}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {onUpdateCreditScore && (
                      <button
                        type="button"
                        disabled={!isAuthenticated}
                        onClick={() => {
                          setEditingScoreId(entry.id);
                          setScoreEditDraft({
                            recorded_date: entry.recorded_date,
                            score: String(entry.score),
                            bureau: entry.bureau,
                            notes: entry.notes,
                          });
                        }}
                        className="rounded border border-slate-300 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Edit
                      </button>
                    )}
                    {onDeleteCreditScore && (
                      <button
                        type="button"
                        disabled={!isAuthenticated}
                        onClick={() => void onDeleteCreditScore(entry.id)}
                        className="rounded border border-red-200 px-2 py-0.5 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50"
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

      {/* Complete Debt Activity & History (Payments, Spending Charges from Outflow, Interest) */}
      <CollapsibleCard
        cardId="debts-recent-activity"
        title={`Debt Transaction History (${filteredActivity.length})`}
        dataHelpTitle="Debt Transaction History"
        dataHelp="Tracks every payment made on the Outflow or Debts page, every spending charge placed on linked credit cards or lines of credit, and every interest charge added here."
        bodyClassName="space-y-4"
        headerActions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter Debt History by Account"
              value={activityDebtFilter}
              onChange={(e) => setActivityDebtFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
            >
              <option value="all">All Debt Accounts</option>
              {debts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.creditor_name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter Debt History by Type"
              value={activityKindFilter}
              onChange={(e) =>
                setActivityKindFilter(
                  e.target.value as "all" | "debt_payment" | "expense" | "debt_interest",
                )
              }
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
            >
              <option value="all">All Activity</option>
              <option value="debt_payment">Payments (-)</option>
              <option value="expense">Spending Charges (+)</option>
              <option value="debt_interest">Interest (+)</option>
            </select>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div
            data-testid="debt-history-kpi-payments"
            className="rounded-lg border border-slate-200 border-l-4 border-l-emerald-500 bg-slate-50 p-3.5"
          >
            <p className="text-xs font-medium text-slate-600">Payments Applied</p>
            <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-emerald-700">
              -{formatCurrency(activityTotals.payments.toFixed(2), currency)}
            </p>
          </div>
          <div
            data-testid="debt-history-kpi-charges"
            className="rounded-lg border border-slate-200 border-l-4 border-l-red-500 bg-slate-50 p-3.5"
          >
            <p className="text-xs font-medium text-slate-600">Outflow Charges Added</p>
            <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-red-700">
              +{formatCurrency(activityTotals.charges.toFixed(2), currency)}
            </p>
          </div>
          <div
            data-testid="debt-history-kpi-interest"
            className="rounded-lg border border-slate-200 border-l-4 border-l-amber-500 bg-slate-50 p-3.5"
          >
            <p className="text-xs font-medium text-slate-600">Interest Added</p>
            <p className="mt-1.5 font-mono text-lg font-bold tabular-nums text-amber-700">
              +{formatCurrency(activityTotals.interest.toFixed(2), currency)}
            </p>
          </div>
        </div>

        {filteredActivity.length === 0 ? (
          <p className="text-xs text-slate-500">
            No matching debt transactions yet. Payments made on Outflow or Debts, card/LOC spending,
            and interest charges will appear here automatically.
          </p>
        ) : (
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto text-sm">
            {filteredActivity.slice(0, 100).map((tx) => {
              const kind = resolveTxKind(tx);
              const linkedDebtId = resolveTxDebtId(tx);
              const linkedDebtName = linkedDebtId ? debtById.get(linkedDebtId)?.creditor_name : null;
              const isPayment = kind === "debt_payment";
              const isInterest = kind === "debt_interest";
              return (
                <li
                  key={tx.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        isPayment
                          ? "bg-emerald-50 text-emerald-700"
                          : isInterest
                            ? "bg-amber-50 text-amber-700"
                            : "bg-red-50 text-red-700"
                      }`}
                    >
                      {isPayment ? "Payment" : isInterest ? "Interest" : "Charge"}
                    </span>
                    <span className="font-medium text-slate-900">
                      {tx.merchant || (isPayment ? "Debt Payment" : "Card Charge")}
                    </span>
                    {linkedDebtName && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                        {linkedDebtName}
                      </span>
                    )}
                    <span className="text-xs text-slate-500">{tx.date}</span>
                  </div>
                  <span
                    className={`font-mono font-semibold ${
                      isPayment
                        ? "text-emerald-700"
                        : isInterest
                          ? "text-amber-700"
                          : "text-red-700"
                    }`}
                  >
                    {isPayment ? "-" : "+"}
                    {formatCurrency(tx.amount, currency)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </CollapsibleCard>

      {/* Add Debt / Credit Card Form at the Bottom */}
      <CollapsibleCard
        cardId="debts-add-form"
        title="Add Debt, Credit Card, or Payment Plan"
        dataHelpTitle="Add Debt Account"
        dataHelp="Only Creditor Name and Current Balance are required. Credit cards and lines of credit automatically sync with the Accounts page."
      >
        <form onSubmit={(e) => void handleAddDebt(e)} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-slate-700">
              Creditor / Card Name *
              <AutocompleteInput
                aria-label="Debt Creditor Name"
                required
                placeholder="e.g., Chase Sapphire, Medical Bill"
                value={creditor}
                onChange={setCreditor}
                onFetchSuggestions={
                  onFetchSuggestions ? (q) => onFetchSuggestions("creditor_name", q) : undefined
                }
                localSuggestions={debts.map((d) => d.creditor_name)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Account Type
              <select
                aria-label="Debt Account Type"
                value={debtType}
                onChange={(e) => setDebtType(e.target.value as DebtType)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {DEBT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-700">
              Current Balance ({currency}) *
              <input
                aria-label="Debt Current Balance"
                type="number"
                step="any"
                min="0"
                required
                placeholder="2500.00"
                value={balance}
                onChange={(e) => setBalance(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-slate-700">
              APR % (optional, defaults to 0%)
              <input
                aria-label="Debt Account APR"
                type="number"
                step="any"
                min="0"
                max="100"
                placeholder="19.99"
                value={apr}
                onChange={(e) => setApr(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Minimum Payment (optional)
              <input
                aria-label="Debt Account Minimum Payment"
                type="number"
                step="any"
                min="0"
                placeholder="75.00"
                value={minPayment}
                onChange={(e) => setMinPayment(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Planned Monthly Payment (optional)
              <input
                aria-label="Debt Account Planned Payment"
                type="number"
                step="any"
                min="0"
                placeholder="150.00"
                value={plannedPayment}
                onChange={(e) => setPlannedPayment(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>

          {isPlannedBelowMin && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Heads up: Your planned payment is below the minimum payment. You can still save this
              debt, though paying under the minimum may incur late fees or impact your credit score.
            </div>
          )}

          <button
            type="submit"
            disabled={!isAuthenticated}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Add Debt Account
          </button>
        </form>
      </CollapsibleCard>
    </div>
  );
}
