"use client";
/**
 * Purpose: Interactive Accounts & Cards management page grouped by account type, showing zero-balance credit cards, linked debt indicators, and add-account form at the bottom.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/AccountsPanel.test.tsx
 * Invariants: Uses step="any"; never clears form inputs on error; communicates strictly via typed callbacks; groups accounts by account_type.
 */

import { useMemo, useState, type FormEvent } from "react";
import { formatCurrency } from "../lib/format";
import type {
  AccountType,
  PaymentAccountCreate,
  PaymentAccountRead,
  PaymentAccountUpdate,
  SuggestionField,
  SuggestionItem,
  TransactionRead,
} from "../types/api";
import { AutocompleteInput } from "./AutocompleteInput";
import { CollapsibleCard } from "./CollapsibleCard";
import { BarChartCard } from "./ProgressCharts";

export interface AccountsPanelProps {
  currency: string;
  monthYear: string;
  isAuthenticated: boolean;
  accounts: PaymentAccountRead[];
  transactions: TransactionRead[];
  onCreateAccount: (payload: PaymentAccountCreate) => Promise<boolean>;
  onUpdateAccount: (accountId: string, payload: PaymentAccountUpdate) => Promise<boolean>;
  onDeleteAccount: (accountId: string) => Promise<boolean>;
  onFetchSuggestions?: (field: SuggestionField, query: string) => Promise<SuggestionItem[]>;
}

const ACCOUNT_TYPES: Array<{ value: AccountType; label: string; groupLabel: string }> = [
  { value: "checking", label: "Chequing Account", groupLabel: "Chequing Accounts" },
  { value: "savings", label: "Savings Account", groupLabel: "Savings Accounts" },
  { value: "credit_card", label: "Credit Card", groupLabel: "Credit Cards" },
  { value: "line_of_credit", label: "Line of Credit", groupLabel: "Lines of Credit" },
  { value: "debit_card", label: "Debit Card", groupLabel: "Debit Cards" },
  { value: "prepaid_credit_card", label: "Prepaid Credit Card", groupLabel: "Prepaid Credit Cards" },
  { value: "cash", label: "Cash Wallet", groupLabel: "Cash Wallets" },
  { value: "e_transfer", label: "Interac e-Transfer", groupLabel: "Interac e-Transfer" },
  { value: "prepaid", label: "Prepaid Card", groupLabel: "Prepaid Cards" },
  { value: "other", label: "Other", groupLabel: "Other Accounts" },
];

const DEBT_ACCOUNT_TYPES = new Set<AccountType>(["credit_card", "line_of_credit"]);

interface EditDraft {
  name: string;
  account_type: AccountType;
  institution: string;
  last_four: string;
  current_balance: string;
  credit_limit: string;
  is_active: boolean;
  notes: string;
}

export function AccountsPanel({
  currency,
  monthYear,
  isAuthenticated,
  accounts,
  transactions,
  onCreateAccount,
  onUpdateAccount,
  onDeleteAccount,
  onFetchSuggestions,
}: AccountsPanelProps) {
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("checking");
  const [institution, setInstitution] = useState("");
  const [lastFour, setLastFour] = useState("");
  const [balance, setBalance] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [notes, setNotes] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);

  const activeAccounts = accounts.filter((a) => a.is_active);
  const liquidTotal = activeAccounts
    .filter((a) => !DEBT_ACCOUNT_TYPES.has(a.account_type))
    .reduce((acc, a) => acc + Number(a.current_balance), 0);
  const cardBalanceTotal = activeAccounts
    .filter((a) => DEBT_ACCOUNT_TYPES.has(a.account_type))
    .reduce((acc, a) => acc + Number(a.current_balance), 0);

  // Spending by payment method in active month
  const methodTotals = new Map<string, number>();
  const txCountByAccount = new Map<string, number>();
  for (const tx of transactions) {
    const method = tx.payment_method || "debit";
    methodTotals.set(method, (methodTotals.get(method) ?? 0) + (Number(tx.amount) || 0));
    if (tx.payment_account_id) {
      txCountByAccount.set(
        tx.payment_account_id,
        (txCountByAccount.get(tx.payment_account_id) ?? 0) + 1,
      );
    }
  }
  const methodBars = Array.from(methodTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([method, amount]) => ({
      label: method.replaceAll("_", " "),
      value: amount,
      tone: method === "credit_card" ? ("danger" as const) : ("primary" as const),
    }));

  // Show credit cards & lines of credit even when balance is $0.00!
  const accountBars = activeAccounts
    .filter((a) => Number(a.current_balance) !== 0 || DEBT_ACCOUNT_TYPES.has(a.account_type))
    .map((a) => ({
      label: a.name,
      sublabel: a.last_four ? `•••• ${a.last_four}` : a.account_type.replaceAll("_", " "),
      value: Number(a.current_balance),
      tone: DEBT_ACCOUNT_TYPES.has(a.account_type)
        ? Number(a.current_balance) === 0
          ? ("positive" as const)
          : ("danger" as const)
        : ("positive" as const),
    }));

  // Group accounts by type in logical order
  const groupedAccounts = useMemo(() => {
    const groups: Array<{
      type: AccountType;
      label: string;
      subtotal: number;
      isDebt: boolean;
      items: PaymentAccountRead[];
    }> = [];
    for (const meta of ACCOUNT_TYPES) {
      const items = accounts.filter((a) => a.account_type === meta.value);
      if (items.length === 0) continue;
      const subtotal = items
        .filter((a) => a.is_active)
        .reduce((sum, a) => sum + Number(a.current_balance), 0);
      groups.push({
        type: meta.value,
        label: meta.groupLabel,
        subtotal,
        isDebt: DEBT_ACCOUNT_TYPES.has(meta.value),
        items,
      });
    }
    return groups;
  }, [accounts]);

  async function handleAdd(e: FormEvent): Promise<void> {
    e.preventDefault();
    const ok = await onCreateAccount({
      name: name.trim(),
      account_type: accountType,
      institution: institution.trim(),
      last_four: lastFour.trim().slice(0, 4),
      current_balance: balance === "" ? "0.00" : balance,
      credit_limit: creditLimit === "" ? null : creditLimit,
      currency,
      notes: notes.trim(),
    });
    if (ok) {
      setName("");
      setInstitution("");
      setLastFour("");
      setBalance("");
      setCreditLimit("");
      setNotes("");
    }
  }

  function startEdit(acc: PaymentAccountRead): void {
    setEditingId(acc.id);
    setEditDraft({
      name: acc.name,
      account_type: acc.account_type,
      institution: acc.institution,
      last_four: acc.last_four,
      current_balance: acc.current_balance,
      credit_limit: acc.credit_limit ?? "",
      is_active: acc.is_active,
      notes: acc.notes,
    });
  }

  async function handleSaveEdit(accountId: string): Promise<void> {
    if (!editDraft) return;
    const ok = await onUpdateAccount(accountId, {
      name: editDraft.name.trim(),
      account_type: editDraft.account_type,
      institution: editDraft.institution.trim(),
      last_four: editDraft.last_four.trim().slice(0, 4),
      current_balance: editDraft.current_balance === "" ? "0.00" : editDraft.current_balance,
      credit_limit: editDraft.credit_limit === "" ? null : editDraft.credit_limit,
      is_active: editDraft.is_active,
      notes: editDraft.notes.trim(),
    });
    if (ok) {
      setEditingId(null);
      setEditDraft(null);
    }
  }

  return (
    <div data-component="accounts-panel" className="space-y-6">
      {/* Accounts Summary */}
      <CollapsibleCard
        cardId="accounts-kpi-summary"
        title="Accounts Summary"
        bodyClassName="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <div
          data-help-title="Cash & Bank Balances"
          data-help="Combined balance of all active chequing, savings, debit, e-Transfer, prepaid, and cash wallet accounts."
        >
          <p className="text-xs text-slate-500">Cash &amp; Bank Balances</p>
          <p className="mt-1 font-mono text-lg font-bold text-emerald-700">
            {formatCurrency(liquidTotal.toFixed(2), currency)}
          </p>
        </div>
        <div
          data-help-title="Tracked Credit & LOC Balances"
          data-help="Combined balance of active credit cards and lines of credit. Reconciled automatically with the Debts page."
        >
          <p className="text-xs text-slate-500">Tracked Credit &amp; LOC Balances</p>
          <p className="mt-1 font-mono text-lg font-bold text-red-700">
            {formatCurrency(cardBalanceTotal.toFixed(2), currency)}
          </p>
        </div>
        <div
          data-help-title="Active Accounts / Cards"
          data-help="Number of active payment accounts available in outflow and debt-payment pickers out of all saved accounts."
        >
          <p className="text-xs text-slate-500">Active Accounts / Cards</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {activeAccounts.length} / {accounts.length}
          </p>
        </div>
        <div
          data-help-title="Top Payment Method"
          data-help="Payment method with the highest total outflow in the currently selected month."
        >
          <p className="text-xs text-slate-500">Top Payment Method ({monthYear})</p>
          <p className="mt-1 text-base font-bold capitalize text-slate-900">
            {methodBars[0]?.label ?? "—"}
          </p>
        </div>
      </CollapsibleCard>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div
          data-help-title="Tracked Account & Card Balances"
          data-help="Green bars show liquid bank/cash balances and $0.00 paid-off credit cards; red bars show outstanding credit card and line-of-credit balances."
        >
          <BarChartCard
            title="Tracked Account & Card Balances"
            currency={currency}
            data={accountBars}
            emptyMessage="No account balances yet."
          />
        </div>
        <div
          data-help-title="Outflow by Payment Method"
          data-help="Breaks down the active month's outflow across debit, cash, Interac e-Transfer, bank transfer, credit card, cheque, and prepaid."
        >
          <BarChartCard
            title={`Outflow by Payment Method (${monthYear})`}
            currency={currency}
            data={methodBars}
            emptyMessage={`No transactions in ${monthYear}.`}
          />
        </div>
      </div>

      {/* Grouped Accounts List */}
      <CollapsibleCard
        cardId="accounts-list"
        className="sm:p-6"
        bodyClassName="space-y-6"
        title={`Your Accounts & Cards (${accounts.length})`}
        titleClassName="text-lg font-semibold text-slate-900"
        dataHelpTitle="Your Accounts & Cards"
        dataHelp="Accounts are grouped by type. Credit cards and lines of credit stay synced with your Debts page and remain visible even at a $0.00 balance."
      >
        {accounts.length === 0 ? (
          <p className="text-sm text-slate-500">
            {isAuthenticated
              ? "No accounts added yet. Add your chequing account, debit card, credit card, or cash wallet below."
              : "Sign in to manage bank accounts, cards, and payment methods."}
          </p>
        ) : (
          <div className="space-y-5">
            {groupedAccounts.map((group) => (
              <section
                key={group.type}
                data-account-group={group.type}
                className="space-y-3"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                  <h3 className="text-sm font-semibold text-slate-800">
                    {group.label}{" "}
                    <span className="font-normal text-slate-500">({group.items.length})</span>
                  </h3>
                  <span
                    className={`font-mono text-xs font-semibold ${
                      group.isDebt && group.subtotal > 0 ? "text-red-700" : "text-emerald-700"
                    }`}
                  >
                    Subtotal: {formatCurrency(group.subtotal.toFixed(2), currency)}
                  </span>
                </div>

                <div className="space-y-3">
                  {group.items.map((acc) => {
                    const isEditing = editingId === acc.id && editDraft !== null;
                    const limitNum = acc.credit_limit ? Number(acc.credit_limit) : 0;
                    const utilPct =
                      limitNum > 0
                        ? Math.min(100, Math.max(0, (Number(acc.current_balance) / limitNum) * 100))
                        : null;
                    const txCount = txCountByAccount.get(acc.id) ?? 0;

                    return (
                      <article
                        key={acc.id}
                        className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4"
                      >
                        {isEditing ? (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                              <input
                                aria-label={`Edit name for ${acc.name}`}
                                type="text"
                                value={editDraft.name}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, name: e.target.value })
                                }
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                              />
                              <select
                                aria-label={`Edit type for ${acc.name}`}
                                value={editDraft.account_type}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    account_type: e.target.value as AccountType,
                                  })
                                }
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                              >
                                {ACCOUNT_TYPES.map((t) => (
                                  <option key={t.value} value={t.value}>
                                    {t.label}
                                  </option>
                                ))}
                              </select>
                              <input
                                aria-label={`Edit institution for ${acc.name}`}
                                type="text"
                                placeholder="Institution"
                                value={editDraft.institution}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, institution: e.target.value })
                                }
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                              <input
                                aria-label={`Edit balance for ${acc.name}`}
                                type="number"
                                step="any"
                                value={editDraft.current_balance}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, current_balance: e.target.value })
                                }
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                              />
                              <input
                                aria-label={`Edit credit limit for ${acc.name}`}
                                type="number"
                                step="any"
                                min="0"
                                placeholder="Credit Limit"
                                value={editDraft.credit_limit}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, credit_limit: e.target.value })
                                }
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                              />
                              <input
                                aria-label={`Edit last four for ${acc.name}`}
                                type="text"
                                maxLength={4}
                                placeholder="Last 4"
                                value={editDraft.last_four}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, last_four: e.target.value })
                                }
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                              />
                              <label className="flex items-center gap-2 text-xs text-slate-700">
                                <input
                                  type="checkbox"
                                  checked={editDraft.is_active}
                                  onChange={(e) =>
                                    setEditDraft({ ...editDraft, is_active: e.target.checked })
                                  }
                                />
                                Active
                              </label>
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => void handleSaveEdit(acc.id)}
                                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                              >
                                Save Account
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(null);
                                  setEditDraft(null);
                                }}
                                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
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
                                  <h4 className="text-base font-semibold text-slate-900">
                                    {acc.name}
                                  </h4>
                                  <span className="rounded bg-white px-2 py-0.5 text-xs text-slate-600">
                                    {acc.account_type.replaceAll("_", " ")}
                                  </span>
                                  {acc.linked_debt_id && (
                                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                                      Synced with Debts
                                    </span>
                                  )}
                                  {acc.last_four && (
                                    <span className="font-mono text-xs text-slate-500">
                                      •••• {acc.last_four}
                                    </span>
                                  )}
                                  {!acc.is_active && (
                                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] text-slate-600">
                                      inactive
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1 text-xs text-slate-600">
                                  {acc.institution ? `${acc.institution} • ` : ""}
                                  Balance:{" "}
                                  <strong className="font-mono text-slate-900">
                                    {formatCurrency(acc.current_balance, currency)}
                                  </strong>
                                  {acc.credit_limit &&
                                    ` • Limit: ${formatCurrency(acc.credit_limit, currency)}`}
                                  {` • ${txCount} tx in ${monthYear}`}
                                </p>
                                {acc.notes && (
                                  <p className="mt-0.5 text-xs text-slate-500">{acc.notes}</p>
                                )}
                              </div>
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => startEdit(acc)}
                                  className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void onDeleteAccount(acc.id)}
                                  className="rounded-md border border-red-200 bg-white px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                            {utilPct !== null && (
                              <div className="space-y-1">
                                <div className="flex justify-between text-[11px] text-slate-500">
                                  <span>Limit Utilization</span>
                                  <span>{utilPct.toFixed(0)}%</span>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                                  <div
                                    className={`h-full rounded-full ${utilPct >= 75 ? "bg-red-500" : "bg-indigo-600"}`}
                                    style={{ width: `${utilPct}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </CollapsibleCard>

      {/* Add Account / Card Form at the Bottom */}
      <CollapsibleCard
        cardId="accounts-add-form"
        title="Add Bank Account, Card, or Cash Wallet"
        dataHelpTitle="Add Bank Account, Card, or Cash Wallet"
        dataHelp="Only Account Name is required. Credit cards and lines of credit automatically sync with the Debts page."
      >
        <form onSubmit={(e) => void handleAdd(e)} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-xs font-medium text-slate-700">
              Account / Card Name *
              <input
                aria-label="Payment Account Name"
                type="text"
                required
                placeholder="e.g., TD Chequing, Cash Wallet"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Account Type
              <select
                aria-label="Payment Account Type"
                value={accountType}
                onChange={(e) => setAccountType(e.target.value as AccountType)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-slate-700">
              Institution (optional)
              <AutocompleteInput
                aria-label="Account Institution"
                placeholder="e.g., TD, RBC, Tangerine"
                value={institution}
                onChange={setInstitution}
                onFetchSuggestions={
                  onFetchSuggestions ? (q) => onFetchSuggestions("institution", q) : undefined
                }
                localSuggestions={accounts.map((a) => a.institution)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <label className="text-xs font-medium text-slate-700">
              Last 4 Digits (optional)
              <input
                aria-label="Account Last Four"
                type="text"
                maxLength={4}
                placeholder="4102"
                value={lastFour}
                onChange={(e) => setLastFour(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Current Balance ({currency})
              <input
                aria-label="Account Current Balance"
                type="number"
                step="any"
                placeholder="1200.00"
                value={balance}
                onChange={(e) => setBalance(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Credit Limit (optional)
              <input
                aria-label="Account Credit Limit"
                type="number"
                step="any"
                min="0"
                placeholder="5000.00"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Notes (optional)
              <input
                aria-label="Account Notes"
                type="text"
                placeholder="e.g., Bills only"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={!isAuthenticated}
            className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 sm:w-auto"
          >
            Add Account / Card
          </button>
        </form>
      </CollapsibleCard>
    </div>
  );
}
