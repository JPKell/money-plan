"use client";
/**
 * Purpose: Interactive Spending Plan panel with inputs at the top, progress chart, category CRUD, transactions, and AI receipts.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/SpendingPlanPanel.test.tsx
 * Invariants: Inputs appear above the category list; syncs dates/limits on month change; never clears forms on error.
 */

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { formatCurrency, getAllowedDateBounds } from "../lib/format";
import type {
  AccountType,
  AISettingsRead,
  AIWarmupRead,
  BudgetCategoryCreate,
  BudgetCategoryUpdate,
  CategoryType,
  DebtPaymentCreate,
  DebtRead,
  MerchantMergeRequest,
  MerchantMergeResult,
  MerchantSummaryItem,
  MonthlyCashFlowSummary,
  PaymentAccountRead,
  PaymentMethod,
  ReceiptConfirmRequest,
  ReceiptRead,
  SpendingPlanRead,
  SpendingPlanUpsert,
  SuggestionField,
  SuggestionItem,
  TransactionCreate,
  TransactionRead,
  TransactionUpdate,
} from "../types/api";
import { AutocompleteInput } from "./AutocompleteInput";
import { CategorySpendingTable } from "./CategorySpendingTable";
import { CollapsibleCard } from "./CollapsibleCard";
import { IncomeOutflowDivergingChart } from "./IncomeOutflowDivergingChart";
import { MerchantMergePanel } from "./MerchantMergePanel";
import { BarChartCard } from "./ProgressCharts";

export interface SpendingPlanPanelProps {
  currency: string;
  monthYear: string;
  isAuthenticated: boolean;
  plan: SpendingPlanRead | null;
  cashFlow?: MonthlyCashFlowSummary | null;
  accounts?: PaymentAccountRead[];
  debts?: DebtRead[];
  transactions: TransactionRead[];
  rangeTransactions?: TransactionRead[];
  spendingRange?: { startDate: string; endDate: string } | null;
  onSpendingRangeChange?: (startDate: string, endDate: string) => Promise<void>;
  pendingReceipt: ReceiptRead | null;
  onUpdatePlanSettings: (payload: SpendingPlanUpsert) => Promise<boolean>;
  onCreateCategory: (payload: BudgetCategoryCreate) => Promise<boolean>;
  onUpdateCategory: (categoryId: string, payload: BudgetCategoryUpdate) => Promise<boolean>;
  onBatchUpdateCategories?: (
    updates: Array<{ categoryId: string; planned_amount: string }>,
  ) => Promise<boolean>;
  onCopyPreviousMonthPlan?: () => Promise<boolean>;
  onDeleteCategory: (categoryId: string) => Promise<boolean>;
  onCreateTransaction: (payload: TransactionCreate) => Promise<boolean>;
  onRecordDebtPayment?: (debtId: string, payload: DebtPaymentCreate) => Promise<boolean>;
  onUpdateTransaction?: (transactionId: string, payload: TransactionUpdate) => Promise<boolean>;
  onDeleteTransaction?: (transactionId: string) => Promise<boolean>;
  onExtractReceipt: (fileName: string, contentBase64: string) => Promise<boolean>;
  onConfirmReceipt: (receiptId: string, payload: ReceiptConfirmRequest) => Promise<boolean>;
  onFetchSuggestions?: (field: SuggestionField, query: string) => Promise<SuggestionItem[]>;
  onCheckDuplicateTransaction?: (
    date: string,
    amount: string,
    merchant: string,
  ) => Promise<TransactionRead[]>;
  onLoadMerchants?: () => Promise<MerchantSummaryItem[]>;
  onMergeMerchants?: (payload: MerchantMergeRequest) => Promise<MerchantMergeResult | null>;
  aiSettings?: AISettingsRead | null;
  onOpenSettings?: () => void;
  onWarmupAI?: () => Promise<AIWarmupRead | null>;
}

const CATEGORY_TYPES: Array<{ value: CategoryType; label: string }> = [
  { value: "fixed_essential", label: "Fixed Essential" },
  { value: "variable", label: "Variable Living" },
  { value: "debt_payment", label: "Debt Payment" },
  { value: "savings", label: "Savings & Recovery" },
];

const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: "debit", label: "Debit" },
  { value: "cash", label: "Cash" },
  { value: "e_transfer", label: "Interac e-Transfer" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "credit_card", label: "Credit Card" },
  { value: "prepaid_credit_card", label: "Prepaid Credit Card" },
  { value: "prepaid", label: "Prepaid Card" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
];

function accountTypeToPaymentMethod(accountType: AccountType): PaymentMethod {
  switch (accountType) {
    case "credit_card":
      return "credit_card";
    case "line_of_credit":
      return "bank_transfer";
    case "prepaid_credit_card":
      return "prepaid_credit_card";
    case "prepaid":
      return "prepaid";
    case "cash":
      return "cash";
    case "e_transfer":
      return "e_transfer";
    case "other":
      return "other";
    case "checking":
    case "savings":
    case "debit_card":
    default:
      return "debit";
  }
}

function findLocalDuplicateTransactions(
  list: TransactionRead[],
  txDate: string,
  amountStr: string,
  merchantStr: string,
): TransactionRead[] {
  const normMerchant = merchantStr.trim().toLowerCase();
  const parsedAmount = Number(amountStr);
  if (!normMerchant || !txDate || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return [];
  }
  const targetCents = Math.round(parsedAmount * 100);
  return list.filter(
    (tx) =>
      tx.date === txDate &&
      Math.round(Number(tx.amount) * 100) === targetCents &&
      tx.merchant.trim().toLowerCase() === normMerchant,
  );
}

function mergeUniqueTransactions(
  first: TransactionRead[],
  second: TransactionRead[],
): TransactionRead[] {
  const seen = new Set<string>();
  const merged: TransactionRead[] = [];
  for (const tx of [...first, ...second]) {
    if (!seen.has(tx.id)) {
      seen.add(tx.id);
      merged.push(tx);
    }
  }
  return merged;
}

export function SpendingPlanPanel({
  currency,
  monthYear,
  isAuthenticated,
  plan,
  cashFlow = null,
  accounts = [],
  debts = [],
  transactions,
  rangeTransactions,
  spendingRange = null,
  onSpendingRangeChange,
  pendingReceipt,
  onUpdatePlanSettings,
  onCreateCategory,
  onUpdateCategory,
  onBatchUpdateCategories,
  onCopyPreviousMonthPlan,
  onDeleteCategory,
  onCreateTransaction,
  onRecordDebtPayment,
  onUpdateTransaction,
  onDeleteTransaction,
  onExtractReceipt,
  onConfirmReceipt,
  onFetchSuggestions,
  onCheckDuplicateTransaction,
  onLoadMerchants,
  onMergeMerchants,
  aiSettings = null,
  onOpenSettings,
  onWarmupAI,
}: SpendingPlanPanelProps) {
  const defaultDate = `${monthYear}-15`;
  const { minDate, maxDate } = getAllowedDateBounds();

  // Plan settings synced with active plan/month
  const [incomeOverride, setIncomeOverride] = useState(plan?.income_override_amount ?? "");
  const [dailyLimit, setDailyLimit] = useState(plan?.daily_limit ?? "");
  const [weeklyLimit, setWeeklyLimit] = useState(plan?.weekly_limit ?? "");

  // Category creation & inline edits
  const [catName, setCatName] = useState("");
  const [catType, setCatType] = useState<CategoryType>("variable");
  const [catAmount, setCatAmount] = useState("");
  const [editingAmounts, setEditingAmounts] = useState<Record<string, string>>({});
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catEditDraft, setCatEditDraft] = useState<{
    name: string;
    type: CategoryType;
    planned_amount: string;
  } | null>(null);
  const [showInactiveCategories, setShowInactiveCategories] = useState(false);

  // Transaction form & inline edit
  const [txCategoryId, setTxCategoryId] = useState("");
  const [txDate, setTxDate] = useState(defaultDate);
  const [txAmount, setTxAmount] = useState("");
  const [txMerchant, setTxMerchant] = useState("");
  const [txPaymentMethod, setTxPaymentMethod] = useState<PaymentMethod>("debit");
  const [txAccountId, setTxAccountId] = useState("");
  const [txUnsecured, setTxUnsecured] = useState(false);
  const [txNotes, setTxNotes] = useState("");
  const [txRemoteDuplicates, setTxRemoteDuplicates] = useState<TransactionRead[]>([]);
  const [txDuplicatePending, setTxDuplicatePending] = useState<TransactionRead[] | null>(null);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [txEditDraft, setTxEditDraft] = useState<{
    category_id: string;
    payment_account_id: string;
    date: string;
    amount: string;
    merchant: string;
    payment_method: PaymentMethod;
    is_unsecured_debt: boolean;
    notes: string;
  } | null>(null);

  // Transaction list filters
  const [txFilterQuery, setTxFilterQuery] = useState("");
  const [txFilterCategory, setTxFilterCategory] = useState("");
  const [txFilterPaymentMethod, setTxFilterPaymentMethod] = useState("");
  const [txFilterAccountId, setTxFilterAccountId] = useState("");
  const [txFilterDebt, setTxFilterDebt] = useState<"all" | "unsecured" | "non_debt">("all");

  // Receipt extraction & confirmation
  const [receiptFileName, setReceiptFileName] = useState("grocery_receipt.jpg");
  const [receiptBase64, setReceiptBase64] = useState("");
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);
  const [receiptExtracting, setReceiptExtracting] = useState(false);
  const [aiWarmingUp, setAiWarmingUp] = useState(false);
  const [aiWarmupMessage, setAiWarmupMessage] = useState<string | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmMerchant, setConfirmMerchant] = useState("");
  const [confirmAmount, setConfirmAmount] = useState("");
  const [confirmDate, setConfirmDate] = useState("");
  const [confirmCategoryId, setConfirmCategoryId] = useState("");
  const [confirmPaymentMethod, setConfirmPaymentMethod] = useState<PaymentMethod>("debit");
  const [confirmAccountId, setConfirmAccountId] = useState("");
  const [confirmUnsecured, setConfirmUnsecured] = useState(false);
  const [receiptRemoteDuplicates, setReceiptRemoteDuplicates] = useState<TransactionRead[]>([]);
  const [receiptDuplicatePending, setReceiptDuplicatePending] = useState<TransactionRead[] | null>(
    null,
  );

  // Debt payment form state (make payments directly on Outflow page)
  const [debtPayTargetId, setDebtPayTargetId] = useState("");
  const [debtPayAmount, setDebtPayAmount] = useState("");
  const [debtPayDate, setDebtPayDate] = useState(defaultDate);
  const [debtPayMethod, setDebtPayMethod] = useState<PaymentMethod>("bank_transfer");
  const [debtPayFromAccountId, setDebtPayFromAccountId] = useState("");
  const [debtPayNotes, setDebtPayNotes] = useState("");

  useEffect(() => {
    setTxDate(`${monthYear}-15`);
    setDebtPayDate(`${monthYear}-15`);
    setConfirmDate("");
  }, [monthYear]);

  useEffect(() => {
    setIncomeOverride(plan?.income_override_amount ?? "");
    setDailyLimit(plan?.daily_limit ?? "");
    setWeeklyLimit(plan?.weekly_limit ?? "");
    setEditingAmounts({});
  }, [plan?.id, plan?.income_override_amount, plan?.daily_limit, plan?.weekly_limit]);

  const activeCategories = (plan?.categories ?? []).filter((c) => !c.is_archived);
  const archivedCategories = [
    ...(plan?.archived_categories ?? []),
    ...(plan?.categories ?? []).filter((c) => c.is_archived),
  ].filter((cat, idx, arr) => arr.findIndex((x) => x.id === cat.id) === idx);
  useEffect(() => {
    const validIds = new Set((plan?.categories ?? []).filter((c) => !c.is_archived).map((c) => c.id));
    setTxCategoryId((prev) => (prev && !validIds.has(prev) ? "" : prev));
    setConfirmCategoryId((prev) => (prev && !validIds.has(prev) ? "" : prev));
  }, [plan]);
  const ocr = (pendingReceipt?.raw_ocr_json ?? {}) as Record<string, unknown>;
  const suggestedMerchant =
    confirmMerchant || (typeof ocr.merchant === "string" ? ocr.merchant : "");
  const suggestedAmount =
    confirmAmount ||
    (ocr.total_amount !== undefined && ocr.total_amount !== null ? String(ocr.total_amount) : "");
  const suggestedDate = confirmDate || (typeof ocr.date === "string" ? ocr.date : defaultDate);
  const suggestedCategoryName =
    typeof ocr.suggested_category === "string" ? ocr.suggested_category : "";
  const matchedSuggestedCat = activeCategories.find(
    (c) => c.name.toLowerCase() === suggestedCategoryName.toLowerCase(),
  );
  const resolvedConfirmCat = confirmCategoryId || matchedSuggestedCat?.id || "";

  // Live duplicate detection for Log Expense
  const effectiveTxDate = txDate || defaultDate;
  const txLocalDuplicates = findLocalDuplicateTransactions(
    transactions,
    effectiveTxDate,
    txAmount,
    txMerchant,
  );
  const txLiveDuplicates = mergeUniqueTransactions(txLocalDuplicates, txRemoteDuplicates);

  useEffect(() => {
    setTxDuplicatePending(null);
    const trimmedMerchant = txMerchant.trim();
    const parsedAmount = Number(txAmount);
    if (
      !onCheckDuplicateTransaction ||
      !isAuthenticated ||
      !trimmedMerchant ||
      !effectiveTxDate ||
      !Number.isFinite(parsedAmount) ||
      parsedAmount <= 0
    ) {
      setTxRemoteDuplicates([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void onCheckDuplicateTransaction(effectiveTxDate, txAmount, trimmedMerchant).then((res) => {
        if (!cancelled) setTxRemoteDuplicates(res);
      });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [onCheckDuplicateTransaction, isAuthenticated, effectiveTxDate, txAmount, txMerchant]);

  // Live duplicate detection for Confirm Receipt
  const receiptLocalDuplicates = pendingReceipt
    ? findLocalDuplicateTransactions(
        transactions,
        suggestedDate,
        suggestedAmount,
        suggestedMerchant,
      )
    : [];
  const receiptLiveDuplicates = mergeUniqueTransactions(
    receiptLocalDuplicates,
    receiptRemoteDuplicates,
  );

  useEffect(() => {
    setReceiptDuplicatePending(null);
    const trimmedMerchant = suggestedMerchant.trim();
    const parsedAmount = Number(suggestedAmount);
    if (
      !pendingReceipt ||
      !onCheckDuplicateTransaction ||
      !isAuthenticated ||
      !trimmedMerchant ||
      !suggestedDate ||
      !Number.isFinite(parsedAmount) ||
      parsedAmount <= 0
    ) {
      setReceiptRemoteDuplicates([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void onCheckDuplicateTransaction(suggestedDate, suggestedAmount, trimmedMerchant).then(
        (res) => {
          if (!cancelled) setReceiptRemoteDuplicates(res);
        },
      );
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    pendingReceipt,
    onCheckDuplicateTransaction,
    isAuthenticated,
    suggestedDate,
    suggestedAmount,
    suggestedMerchant,
  ]);

  async function handleSaveSettings(e: FormEvent): Promise<void> {
    e.preventDefault();
    await onUpdatePlanSettings({
      month_year: monthYear,
      income_override_amount: incomeOverride ? incomeOverride : null,
      daily_limit: dailyLimit ? dailyLimit : null,
      weekly_limit: weeklyLimit ? weeklyLimit : null,
      seed_presets: true,
    });
  }

  async function handleAddCategory(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!plan) return;
    const ok = await onCreateCategory({
      plan_id: plan.id,
      name: catName.trim(),
      type: catType,
      planned_amount: catAmount || "0.00",
    });
    if (ok) {
      setCatName("");
      setCatAmount("");
    }
  }

  async function submitTransaction(): Promise<void> {
    const ok = await onCreateTransaction({
      category_id: txCategoryId || null,
      payment_account_id: txAccountId || null,
      date: effectiveTxDate,
      amount: txAmount,
      merchant: txMerchant.trim(),
      payment_method: txPaymentMethod,
      is_unsecured_debt: txUnsecured,
      notes: txNotes.trim(),
    });
    if (ok) {
      setTxAmount("");
      setTxMerchant("");
      setTxNotes("");
      setTxUnsecured(txPaymentMethod === "credit_card");
      setTxDuplicatePending(null);
      setTxRemoteDuplicates([]);
    }
  }

  async function handleAddTransaction(e: FormEvent): Promise<void> {
    e.preventDefault();
    const trimmedMerchant = txMerchant.trim();
    let matches = txLiveDuplicates;
    if (
      matches.length === 0 &&
      onCheckDuplicateTransaction &&
      isAuthenticated &&
      trimmedMerchant &&
      Number(txAmount) > 0
    ) {
      const remote = await onCheckDuplicateTransaction(effectiveTxDate, txAmount, trimmedMerchant);
      matches = mergeUniqueTransactions(txLocalDuplicates, remote);
      if (remote.length > 0) setTxRemoteDuplicates(remote);
    }
    if (matches.length > 0) {
      setTxDuplicatePending(matches);
      return;
    }
    await submitTransaction();
  }

  function handleClearReceiptPhoto(): void {
    setReceiptPreviewUrl(null);
    setReceiptBase64("");
    setReceiptFileName("grocery_receipt.jpg");
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleFileSelected(e: ChangeEvent<HTMLInputElement>): void {
    const file = e.target.files?.[0];
    if (!file) return;
    const safeName = file.name || `receipt_${Date.now()}.jpg`;
    setReceiptFileName(safeName);
    const isImage = file.type.startsWith("image/");
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const base64Part = result.includes(",") ? (result.split(",")[1] ?? "") : result;
      setReceiptBase64(base64Part);
      if (isImage && result) {
        setReceiptPreviewUrl(result);
        // Downscale large mobile camera photos to <= 1600px JPEG for fast upload & LLM limits
        if (typeof window !== "undefined" && typeof Image !== "undefined") {
          const img = new Image();
          img.onload = () => {
            try {
              const maxDim = 1600;
              const { width, height } = img;
              if (width > maxDim || height > maxDim) {
                const scale = Math.min(maxDim / width, maxDim / height);
                const canvas = document.createElement("canvas");
                canvas.width = Math.max(1, Math.round(width * scale));
                canvas.height = Math.max(1, Math.round(height * scale));
                const ctx = canvas.getContext("2d");
                if (ctx) {
                  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                  const compressed = canvas.toDataURL("image/jpeg", 0.85);
                  const compressedB64 = compressed.includes(",")
                    ? (compressed.split(",")[1] ?? "")
                    : compressed;
                  if (compressedB64) {
                    setReceiptBase64(compressedB64);
                    setReceiptPreviewUrl(compressed);
                  }
                }
              }
            } catch {
              // Keep original FileReader output when canvas resizing is unavailable
            }
          };
          img.src = result;
        }
      } else {
        setReceiptPreviewUrl(null);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleExtract(e: FormEvent): Promise<void> {
    e.preventDefault();
    setConfirmMerchant("");
    setConfirmAmount("");
    setConfirmDate("");
    setConfirmCategoryId("");
    setReceiptExtracting(true);
    try {
      await onExtractReceipt(receiptFileName.trim() || "receipt.jpg", receiptBase64);
    } finally {
      setReceiptExtracting(false);
    }
  }

  async function submitConfirmReceipt(): Promise<void> {
    if (!pendingReceipt) return;
    const ok = await onConfirmReceipt(pendingReceipt.id, {
      category_id: resolvedConfirmCat || null,
      payment_account_id: confirmAccountId || null,
      date: suggestedDate,
      amount: suggestedAmount,
      merchant: suggestedMerchant,
      payment_method: confirmPaymentMethod,
      is_unsecured_debt: confirmUnsecured,
      notes: "Confirmed from AI receipt extraction",
    });
    if (ok) {
      setConfirmMerchant("");
      setConfirmAmount("");
      setConfirmDate("");
      setConfirmCategoryId("");
      setConfirmUnsecured(confirmPaymentMethod === "credit_card");
      setReceiptDuplicatePending(null);
      setReceiptRemoteDuplicates([]);
      handleClearReceiptPhoto();
    }
  }

  async function handleConfirm(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!pendingReceipt) return;
    const trimmedMerchant = suggestedMerchant.trim();
    let matches = receiptLiveDuplicates;
    if (
      matches.length === 0 &&
      onCheckDuplicateTransaction &&
      isAuthenticated &&
      trimmedMerchant &&
      Number(suggestedAmount) > 0
    ) {
      const remote = await onCheckDuplicateTransaction(
        suggestedDate,
        suggestedAmount,
        trimmedMerchant,
      );
      matches = mergeUniqueTransactions(receiptLocalDuplicates, remote);
      if (remote.length > 0) setReceiptRemoteDuplicates(remote);
    }
    if (matches.length > 0) {
      setReceiptDuplicatePending(matches);
      return;
    }
    await submitConfirmReceipt();
  }

  const totalSpentMonth = transactions.reduce((sum, tx) => sum + Number(tx.amount), 0);

  const txFilterCategoryOptions = Array.from(
    new Map(
      [
        ...activeCategories.map((c) => c.name.trim()),
        ...transactions
          .map((t) => {
            const matched = t.category_id
              ? activeCategories.find((c) => c.id === t.category_id)
              : undefined;
            return (matched?.name ?? t.category_name ?? "").trim();
          })
          .filter(Boolean),
      ]
        .filter(Boolean)
        .map((name) => [name.toLowerCase(), name] as const),
    ).values(),
  ).sort((a, b) => a.localeCompare(b));

  const hasActiveTxFilters = Boolean(
    txFilterQuery.trim() ||
      txFilterCategory ||
      txFilterPaymentMethod ||
      txFilterAccountId ||
      txFilterDebt !== "all",
  );

  const filteredTransactions = transactions.filter((tx) => {
    const matchedCat =
      (tx.category_id ? activeCategories.find((c) => c.id === tx.category_id) : undefined) ??
      (tx.category_name
        ? activeCategories.find(
            (c) => c.name.trim().toLowerCase() === tx.category_name?.trim().toLowerCase(),
          )
        : undefined);
    const resolvedCatName = (matchedCat?.name ?? tx.category_name ?? "").trim();

    if (txFilterQuery.trim()) {
      const q = txFilterQuery.trim().toLowerCase();
      const merchantText = (tx.merchant || "Expense").toLowerCase();
      const notesText = (tx.notes || "").toLowerCase();
      if (!merchantText.includes(q) && !notesText.includes(q)) return false;
    }

    if (txFilterCategory === "__uncategorized__") {
      if (resolvedCatName) return false;
    } else if (txFilterCategory) {
      if (resolvedCatName.toLowerCase() !== txFilterCategory.toLowerCase()) return false;
    }

    if (txFilterPaymentMethod) {
      const txMethod = (tx.payment_method || "debit").toLowerCase();
      if (txMethod !== txFilterPaymentMethod.toLowerCase()) return false;
    }

    if (txFilterAccountId === "__none__") {
      if (tx.payment_account_id) return false;
    } else if (txFilterAccountId) {
      if (tx.payment_account_id !== txFilterAccountId) return false;
    }

    if (txFilterDebt === "unsecured" && !tx.is_unsecured_debt) return false;
    if (txFilterDebt === "non_debt" && tx.is_unsecured_debt) return false;

    return true;
  });

  const filteredSpentTotal = filteredTransactions.reduce((sum, tx) => sum + Number(tx.amount), 0);

  function clearTxFilters(): void {
    setTxFilterQuery("");
    setTxFilterCategory("");
    setTxFilterPaymentMethod("");
    setTxFilterAccountId("");
    setTxFilterDebt("all");
  }
  const changedCategoryUpdates = Object.entries(editingAmounts)
    .map(([categoryId, planned_amount]) => ({ categoryId, planned_amount: planned_amount || "0.00" }))
    .filter(({ categoryId, planned_amount }) => {
      const cat = activeCategories.find((c) => c.id === categoryId);
      return cat && Number(cat.planned_amount) !== Number(planned_amount);
    });

  async function handleSaveAllCategories(): Promise<void> {
    if (changedCategoryUpdates.length === 0) return;
    if (onBatchUpdateCategories) {
      const ok = await onBatchUpdateCategories(changedCategoryUpdates);
      if (ok) setEditingAmounts({});
      return;
    }
    for (const upd of changedCategoryUpdates) {
      await onUpdateCategory(upd.categoryId, { planned_amount: upd.planned_amount });
    }
    setEditingAmounts({});
  }

  async function handleQuickFillFromActuals(): Promise<void> {
    const activeById = new Map(activeCategories.map((c) => [c.id, c]));
    const activeByName = new Map(
      activeCategories.map((c) => [c.name.trim().toLowerCase(), c]),
    );
    const spentByCat = new Map<string, number>();
    for (const tx of transactions) {
      const matchedCat =
        (tx.category_id ? activeById.get(tx.category_id) : undefined) ??
        (tx.category_name ? activeByName.get(tx.category_name.trim().toLowerCase()) : undefined);
      if (!matchedCat) continue;
      spentByCat.set(
        matchedCat.id,
        (spentByCat.get(matchedCat.id) ?? 0) + (Number(tx.amount) || 0),
      );
    }
    const updates = activeCategories
      .filter((c) => Number(c.planned_amount) === 0 && (spentByCat.get(c.id) ?? 0) > 0)
      .map((c) => ({
        categoryId: c.id,
        planned_amount: (spentByCat.get(c.id) ?? 0).toFixed(2),
      }));
    if (updates.length === 0) return;
    if (onBatchUpdateCategories) {
      await onBatchUpdateCategories(updates);
    } else {
      for (const upd of updates) {
        await onUpdateCategory(upd.categoryId, { planned_amount: upd.planned_amount });
      }
    }
  }

  const allocationBars = [
    { label: "Fixed Essentials", value: Number(plan?.fixed_essentials_total ?? 0), tone: "primary" as const },
    { label: "Variable Living", value: Number(plan?.variable_total ?? 0), tone: "secondary" as const },
    { label: "Debt Payments", value: Number(plan?.debt_payment_total ?? 0), tone: "danger" as const },
    { label: "Savings & Recovery", value: Number(plan?.savings_total ?? 0), tone: "positive" as const },
    { label: `Actual Spent (${monthYear})`, value: totalSpentMonth, tone: "danger" as const },
  ].filter((b) => b.value > 0);

  return (
    <div data-component="spending-plan-panel" className="space-y-6">
      {/* TOP: Receipt Extraction (left) + Log Expense (right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CollapsibleCard
          cardId="spending-receipt-extraction"
          headingAs="h3"
          title="Receipt Extraction"
          dataHelpTitle="AI Receipt Extraction"
          dataHelp="Snap a photo with your mobile camera or upload a receipt image/PDF to extract merchant, date, total, and suggested category before confirming. Configure your AI endpoint under AI Settings."
          bodyClassName="space-y-4"
          headerActions={
            <div className="flex items-center gap-2">
              {aiSettings && (
                <span
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                    aiSettings.effective_provider === "vision_llm"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-amber-200 bg-amber-50 text-amber-700"
                  }`}
                >
                  {aiSettings.effective_provider === "vision_llm"
                    ? `Vision AI${aiSettings.ai_vision_model ? ` · ${aiSettings.ai_vision_model}` : ""}`
                    : "Mock / Demo"}
                </span>
              )}
              {onWarmupAI && aiSettings?.effective_provider === "vision_llm" && (
                <button
                  type="button"
                  disabled={!isAuthenticated || aiWarmingUp}
                  onClick={async () => {
                    setAiWarmingUp(true);
                    setAiWarmupMessage(null);
                    try {
                      const res = await onWarmupAI();
                      if (res) {
                        setAiWarmupMessage(res.message);
                      }
                    } finally {
                      setAiWarmingUp(false);
                    }
                  }}
                  title="Pre-load your remote/local AI vision model into memory before scanning a receipt"
                  className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                >
                  {aiWarmingUp ? "Warming up…" : "Warm Up AI"}
                </button>
              )}
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  AI Settings
                </button>
              )}
            </div>
          }
        >
          {aiWarmupMessage && (
            <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-700">
              {aiWarmupMessage}
            </p>
          )}
          <form onSubmit={(e) => void handleExtract(e)} className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white transition hover:bg-slate-800 ${
                  !isAuthenticated ? "pointer-events-none opacity-50" : ""
                }`}
              >
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
                <span>Take Photo (Camera)</span>
                <input
                  ref={cameraInputRef}
                  aria-label="Take Receipt Photo"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={!isAuthenticated}
                  onChange={handleFileSelected}
                  className="sr-only"
                />
              </label>

              <label
                className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 ${
                  !isAuthenticated ? "pointer-events-none opacity-50" : ""
                }`}
              >
                <svg
                  className="h-4 w-4 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <span>Choose File / Photo</span>
                <input
                  ref={fileInputRef}
                  aria-label="Receipt File Upload"
                  type="file"
                  accept="image/*,application/pdf"
                  disabled={!isAuthenticated}
                  onChange={handleFileSelected}
                  className="sr-only"
                />
              </label>
            </div>

            {receiptPreviewUrl && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="flex items-center gap-3 overflow-hidden">
                  <img
                    src={receiptPreviewUrl}
                    alt="Captured receipt preview"
                    className="h-16 w-16 shrink-0 rounded-md border border-slate-200 bg-white object-cover"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-slate-900">
                      {receiptFileName}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Photo ready to extract
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClearReceiptPhoto}
                  className="shrink-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Clear Photo
                </button>
              </div>
            )}

            <div className="flex gap-2">
              <input
                aria-label="Receipt File Name"
                type="text"
                required
                value={receiptFileName}
                onChange={(e) => setReceiptFileName(e.target.value)}
                className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="submit"
                disabled={!isAuthenticated || receiptExtracting}
                className="rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {receiptExtracting ? "Extracting..." : "Extract Receipt"}
              </button>
            </div>
          </form>

          {pendingReceipt && (
            <form
              onSubmit={(e) => void handleConfirm(e)}
              className="space-y-3 rounded-lg border border-indigo-200 bg-indigo-50/40 p-4"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-900">
                  Pending Receipt Confirmation
                </p>
                {ocr.confidence_score !== undefined && (
                  <span className="rounded bg-white px-2 py-0.5 text-xs text-slate-600">
                    Confidence: {Math.round(Number(ocr.confidence_score) * 100)}%
                  </span>
                )}
              </div>
              {suggestedCategoryName && (
                <p className="text-xs text-slate-600">
                  Suggested Category: <strong>{suggestedCategoryName}</strong>
                </p>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <AutocompleteInput
                  aria-label="Confirm Receipt Merchant"
                  required
                  value={suggestedMerchant}
                  onChange={setConfirmMerchant}
                  onFetchSuggestions={
                    onFetchSuggestions ? (q) => onFetchSuggestions("merchant", q) : undefined
                  }
                  localSuggestions={transactions.map((t) => t.merchant)}
                  onSelectSuggestion={(item) => {
                    if (item.hint) {
                      const matched = activeCategories.find(
                        (c) => c.name.trim().toLowerCase() === item.hint!.trim().toLowerCase(),
                      );
                      if (matched) setConfirmCategoryId(matched.id);
                    }
                  }}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
                <input
                  aria-label="Confirm Receipt Amount"
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  value={suggestedAmount}
                  onChange={(e) => setConfirmAmount(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  aria-label="Confirm Receipt Date"
                  type="date"
                  min={minDate}
                  max={maxDate}
                  required
                  value={suggestedDate}
                  onChange={(e) => setConfirmDate(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
                <select
                  aria-label="Confirm Receipt Category"
                  value={resolvedConfirmCat}
                  onChange={(e) => setConfirmCategoryId(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="">Uncategorized</option>
                  {activeCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select
                  aria-label="Confirm Receipt Payment Method"
                  value={confirmPaymentMethod}
                  onChange={(e) => {
                    const next = e.target.value as PaymentMethod;
                    setConfirmPaymentMethod(next);
                    setConfirmUnsecured(next === "credit_card");
                  }}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  {PAYMENT_METHODS.map((pm) => (
                    <option key={pm.value} value={pm.value}>
                      Method: {pm.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Confirm Receipt Account"
                  value={confirmAccountId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setConfirmAccountId(nextId);
                    const matched = accounts.find((a) => a.id === nextId);
                    if (matched) {
                      setConfirmPaymentMethod(accountTypeToPaymentMethod(matched.account_type));
                      setConfirmUnsecured(
                        matched.account_type === "credit_card" ||
                          matched.account_type === "line_of_credit",
                      );
                    }
                  }}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="">Account / Card (optional)</option>
                  {accounts
                    .filter((a) => a.is_active)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={confirmUnsecured}
                  onChange={(e) => setConfirmUnsecured(e.target.checked)}
                />
                Mark as unsecured debt
              </label>

              {receiptLiveDuplicates.length > 0 && !receiptDuplicatePending && (
                <div
                  role="alert"
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
                >
                  <p className="font-semibold">Possible duplicate entry detected</p>
                  <p className="mt-0.5">
                    Already logged{" "}
                    <strong>{receiptLiveDuplicates[0]!.merchant}</strong> for{" "}
                    <strong>{formatCurrency(receiptLiveDuplicates[0]!.amount, currency)}</strong>{" "}
                    on <strong>{receiptLiveDuplicates[0]!.date}</strong>
                    {receiptLiveDuplicates[0]!.category_name
                      ? ` (${receiptLiveDuplicates[0]!.category_name})`
                      : ""}
                    .
                  </p>
                </div>
              )}

              {receiptDuplicatePending && receiptDuplicatePending.length > 0 ? (
                <div
                  role="alert"
                  className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
                >
                  <p className="font-semibold">
                    Duplicate Warning ({receiptDuplicatePending.length}{" "}
                    {receiptDuplicatePending.length === 1 ? "matching entry" : "matching entries"})
                  </p>
                  <p>
                    An entry for <strong>{receiptDuplicatePending[0]!.merchant}</strong> of{" "}
                    <strong>{formatCurrency(receiptDuplicatePending[0]!.amount, currency)}</strong>{" "}
                    on <strong>{receiptDuplicatePending[0]!.date}</strong> already exists in your
                    ledger. Do you still want to commit this receipt?
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void submitConfirmReceipt()}
                      className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                    >
                      Confirm Anyway (Allow Duplicate)
                    </button>
                    <button
                      type="button"
                      onClick={() => setReceiptDuplicatePending(null)}
                      className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="submit"
                  className="rounded-md bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-emerald-500"
                >
                  Confirm &amp; Commit to Ledger
                </button>
              )}
            </form>
          )}
        </CollapsibleCard>

        <CollapsibleCard
          cardId="spending-log-expense"
          headingAs="h3"
          title={`Log Outflow (${txDate ? txDate.slice(0, 7) : monthYear})`}
          dataHelpTitle="Log Outflow"
          dataHelp="Record any purchase or bill. Choosing a Credit Card or Line of Credit automatically adds the charge to its linked Debt balance and tracks it on the Debts page."
        >
          <form onSubmit={(e) => void handleAddTransaction(e)} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <select
                aria-label="Transaction Category"
                value={txCategoryId}
                onChange={(e) => setTxCategoryId(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Uncategorized</option>
                {activeCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                aria-label="Transaction Date"
                type="date"
                min={minDate}
                max={maxDate}
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <AutocompleteInput
                aria-label="Transaction Merchant"
                placeholder="Merchant / payee (optional)"
                value={txMerchant}
                onChange={setTxMerchant}
                onFetchSuggestions={
                  onFetchSuggestions ? (q) => onFetchSuggestions("merchant", q) : undefined
                }
                localSuggestions={transactions.map((t) => t.merchant)}
                onSelectSuggestion={(item) => {
                  if (item.hint) {
                    const matched = activeCategories.find(
                      (c) => c.name.trim().toLowerCase() === item.hint!.trim().toLowerCase(),
                    );
                    if (matched) setTxCategoryId(matched.id);
                  }
                }}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                aria-label="Transaction Amount"
                type="number"
                step="any"
                min="0.01"
                required
                placeholder="Amount *"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <select
                aria-label="Transaction Payment Method"
                value={txPaymentMethod}
                onChange={(e) => {
                  const next = e.target.value as PaymentMethod;
                  setTxPaymentMethod(next);
                  setTxUnsecured(next === "credit_card");
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm.value} value={pm.value}>
                    Method: {pm.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Transaction Account"
                value={txAccountId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setTxAccountId(nextId);
                  const matched = accounts.find((a) => a.id === nextId);
                  if (matched) {
                    setTxPaymentMethod(accountTypeToPaymentMethod(matched.account_type));
                    setTxUnsecured(
                      matched.account_type === "credit_card" ||
                        matched.account_type === "line_of_credit",
                    );
                  }
                }}
                className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Account / Card (optional)</option>
                {accounts
                  .filter((a) => a.is_active)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.last_four ? ` (•••• ${a.last_four})` : ""}
                    </option>
                  ))}
              </select>
            </div>
            <AutocompleteInput
              aria-label="Transaction Notes"
              placeholder="Notes (optional)"
              value={txNotes}
              onChange={setTxNotes}
              onFetchSuggestions={
                onFetchSuggestions ? (q) => onFetchSuggestions("transaction_notes", q) : undefined
              }
              localSuggestions={transactions
                .map((t) => t.notes)
                .filter((n) => Boolean(n) && !n.startsWith("recurring_id:"))}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={txUnsecured}
                onChange={(e) => setTxUnsecured(e.target.checked)}
              />
              Incurred as new unsecured debt
            </label>

            {txLiveDuplicates.length > 0 && !txDuplicatePending && (
              <div
                role="alert"
                className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
              >
                <p className="font-semibold">Possible duplicate entry detected</p>
                <p className="mt-0.5">
                  Already logged <strong>{txLiveDuplicates[0]!.merchant}</strong> for{" "}
                  <strong>{formatCurrency(txLiveDuplicates[0]!.amount, currency)}</strong> on{" "}
                  <strong>{txLiveDuplicates[0]!.date}</strong>
                  {txLiveDuplicates[0]!.category_name
                    ? ` (${txLiveDuplicates[0]!.category_name})`
                    : ""}
                  .
                </p>
              </div>
            )}

            {txDuplicatePending && txDuplicatePending.length > 0 ? (
              <div
                role="alert"
                className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
              >
                <p className="font-semibold">
                  Duplicate Warning ({txDuplicatePending.length}{" "}
                  {txDuplicatePending.length === 1 ? "matching entry" : "matching entries"})
                </p>
                <p>
                  You already have <strong>{txDuplicatePending[0]!.merchant}</strong> for{" "}
                  <strong>{formatCurrency(txDuplicatePending[0]!.amount, currency)}</strong> on{" "}
                  <strong>{txDuplicatePending[0]!.date}</strong>
                  {txDuplicatePending[0]!.category_name
                    ? ` in ${txDuplicatePending[0]!.category_name}`
                    : ""}
                  . Save this entry anyway?
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void submitTransaction()}
                    className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Save Anyway (Allow Duplicate)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxDuplicatePending(null)}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="submit"
                disabled={!isAuthenticated}
                className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Record Transaction
              </button>
            )}
          </form>
        </CollapsibleCard>
      </div>

      {/* Make Debt / Card Payment directly on the Outflow page */}
      {onRecordDebtPayment && (
        <CollapsibleCard
          cardId="outflow-debt-payment"
          headingAs="h3"
          title="Make a Debt or Credit Card Payment"
          dataHelpTitle="Make a Debt or Credit Card Payment"
          dataHelp="Record a payment toward any credit card, line of credit, or debt directly from Outflow. Automatically deducts from your chosen bank account, reduces the linked Debt & Account balance, and tracks history on the Debts page."
        >
          {debts.length === 0 ? (
            <p className="text-xs text-slate-500">
              No debt or credit card accounts yet. Add one on the Debts or Accounts page to make
              payments here.
            </p>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const resolvedId =
                  debtPayTargetId ||
                  debts.find((d) => d.status === "active")?.id ||
                  debts[0]?.id ||
                  "";
                if (!resolvedId || !debtPayAmount || Number(debtPayAmount) <= 0) return;
                const ok = await onRecordDebtPayment(resolvedId, {
                  amount: debtPayAmount,
                  payment_date: debtPayDate || defaultDate,
                  payment_method: debtPayMethod,
                  payment_account_id: debtPayFromAccountId || null,
                  notes: debtPayNotes.trim(),
                });
                if (ok) {
                  setDebtPayAmount("");
                  setDebtPayNotes("");
                }
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="text-xs font-medium text-slate-700">
                  Pay Toward (Debt / Card) *
                  <select
                    aria-label="Outflow Payment Target Debt"
                    value={
                      debtPayTargetId ||
                      debts.find((d) => d.status === "active")?.id ||
                      debts[0]?.id ||
                      ""
                    }
                    onChange={(e) => setDebtPayTargetId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {debts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.creditor_name} ({formatCurrency(d.balance, currency)})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-slate-700">
                  From Account (optional)
                  <select
                    aria-label="Outflow Payment Source Account"
                    value={debtPayFromAccountId}
                    onChange={(e) => setDebtPayFromAccountId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">None / Unspecified</option>
                    {accounts
                      .filter(
                        (a) =>
                          a.is_active &&
                          a.account_type !== "credit_card" &&
                          a.account_type !== "line_of_credit",
                      )
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({formatCurrency(a.current_balance, currency)})
                        </option>
                      ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Payment Amount ({currency}) *
                  <input
                    aria-label="Outflow Payment Amount"
                    type="number"
                    step="any"
                    min="0.01"
                    required
                    placeholder="250.00"
                    value={debtPayAmount}
                    onChange={(e) => setDebtPayAmount(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="text-xs font-medium text-slate-700">
                  Payment Date
                  <input
                    aria-label="Outflow Payment Date"
                    type="date"
                    min={minDate}
                    max={maxDate}
                    value={debtPayDate}
                    onChange={(e) => setDebtPayDate(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Method
                  <select
                    aria-label="Outflow Payment Method"
                    value={debtPayMethod}
                    onChange={(e) => setDebtPayMethod(e.target.value as PaymentMethod)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="e_transfer">Interac e-Transfer</option>
                    <option value="debit">Debit</option>
                    <option value="cash">Cash</option>
                    <option value="cheque">Cheque</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Notes (optional)
                  <input
                    aria-label="Outflow Payment Notes"
                    type="text"
                    placeholder="Confirmation # or note"
                    value={debtPayNotes}
                    onChange={(e) => setDebtPayNotes(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={!isAuthenticated}
                  className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  Record Debt Payment
                </button>
                {(() => {
                  const chosen = debts.find(
                    (d) =>
                      d.id ===
                      (debtPayTargetId ||
                        debts.find((x) => x.status === "active")?.id ||
                        debts[0]?.id),
                  );
                  if (!chosen || Number(chosen.planned_payment) <= 0) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => setDebtPayAmount(chosen.planned_payment)}
                      className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Use Planned ({formatCurrency(chosen.planned_payment, currency)})
                    </button>
                  );
                })()}
              </div>
            </form>
          )}
        </CollapsibleCard>
      )}

      {/* Diverging Income vs Outflow Data Viz */}
      <IncomeOutflowDivergingChart
        currency={currency}
        monthYear={monthYear}
        cashFlow={cashFlow}
        plan={plan}
        transactions={transactions}
      />

      {/* Transactions for Selected Month */}
      {transactions.length > 0 && (
        <CollapsibleCard
          cardId="spending-transactions-list"
          headingAs="h3"
          title={`Transactions in ${monthYear} (${
            hasActiveTxFilters
              ? `${filteredTransactions.length} of ${transactions.length}`
              : transactions.length
          })`}
          headerActions={
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
                {hasActiveTxFilters ? "Filtered total: " : "Total: "}
                {formatCurrency(
                  (hasActiveTxFilters ? filteredSpentTotal : totalSpentMonth).toFixed(2),
                  currency,
                )}
              </span>
              {hasActiveTxFilters && (
                <button
                  type="button"
                  onClick={clearTxFilters}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Clear Filters
                </button>
              )}
            </div>
          }
        >

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <input
              aria-label="Filter transactions by merchant or notes"
              type="search"
              placeholder="Search merchant or notes..."
              value={txFilterQuery}
              onChange={(e) => setTxFilterQuery(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
            />
            <select
              aria-label="Filter transactions by category"
              value={txFilterCategory}
              onChange={(e) => setTxFilterCategory(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
            >
              <option value="">All Categories</option>
              <option value="__uncategorized__">Uncategorized</option>
              {txFilterCategoryOptions.map((catNameOption) => (
                <option key={catNameOption} value={catNameOption}>
                  {catNameOption}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter transactions by payment type"
              value={txFilterPaymentMethod}
              onChange={(e) => setTxFilterPaymentMethod(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
            >
              <option value="">All Payment Types</option>
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm.value} value={pm.value}>
                  {pm.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter transactions by account"
              value={txFilterAccountId}
              onChange={(e) => setTxFilterAccountId(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
            >
              <option value="">All Accounts / Cards</option>
              <option value="__none__">No Account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.last_four ? ` (•••• ${a.last_four})` : ""}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter transactions by debt status"
              value={txFilterDebt}
              onChange={(e) =>
                setTxFilterDebt(e.target.value as "all" | "unsecured" | "non_debt")
              }
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
            >
              <option value="all">All Debt Types</option>
              <option value="unsecured">Unsecured Debt Only</option>
              <option value="non_debt">Non-Debt Only</option>
            </select>
          </div>

          {filteredTransactions.length === 0 ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-xs text-slate-600">
              <span>No transactions match the current filters.</span>
              <button
                type="button"
                onClick={clearTxFilters}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <ul className="mt-3 max-h-96 divide-y divide-slate-100 overflow-y-auto text-sm">
              {filteredTransactions.map((tx) => {
              const linkedAcc = tx.payment_account_id
                ? accounts.find((a) => a.id === tx.payment_account_id)
                : null;
              const matchedCat =
                (tx.category_id
                  ? activeCategories.find((c) => c.id === tx.category_id)
                  : undefined) ??
                (tx.category_name
                  ? activeCategories.find(
                      (c) => c.name.trim().toLowerCase() === tx.category_name?.trim().toLowerCase(),
                    )
                  : undefined);
              const matchedCatName = matchedCat?.name ?? tx.category_name;
              const isEditingTx = editingTxId === tx.id && txEditDraft !== null;

              if (isEditingTx) {
                return (
                  <li key={tx.id} className="space-y-2 bg-slate-50 p-3 rounded-lg my-1">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                      <AutocompleteInput
                        aria-label={`Edit merchant for ${tx.merchant || "Expense"}`}
                        placeholder="Merchant"
                        value={txEditDraft.merchant}
                        onChange={(next) => setTxEditDraft({ ...txEditDraft, merchant: next })}
                        onFetchSuggestions={
                          onFetchSuggestions ? (q) => onFetchSuggestions("merchant", q) : undefined
                        }
                        localSuggestions={transactions.map((t) => t.merchant)}
                        onSelectSuggestion={(item) => {
                          if (item.hint) {
                            const matched = activeCategories.find(
                              (c) =>
                                c.name.trim().toLowerCase() === item.hint!.trim().toLowerCase(),
                            );
                            if (matched) {
                              setTxEditDraft((prev) =>
                                prev ? { ...prev, merchant: item.value, category_id: matched.id } : prev,
                              );
                            }
                          }
                        }}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        aria-label={`Edit date for ${tx.merchant || "Expense"}`}
                        type="date"
                        min={minDate}
                        max={maxDate}
                        value={txEditDraft.date}
                        onChange={(e) => setTxEditDraft({ ...txEditDraft, date: e.target.value })}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <input
                        aria-label={`Edit amount for ${tx.merchant || "Expense"}`}
                        type="number"
                        step="any"
                        min="0.01"
                        value={txEditDraft.amount}
                        onChange={(e) => setTxEditDraft({ ...txEditDraft, amount: e.target.value })}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                      <select
                        aria-label={`Edit category for ${tx.merchant || "Expense"}`}
                        value={txEditDraft.category_id}
                        onChange={(e) =>
                          setTxEditDraft({ ...txEditDraft, category_id: e.target.value })
                        }
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="">Uncategorized</option>
                        {activeCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <select
                        aria-label={`Edit payment method for ${tx.merchant || "Expense"}`}
                        value={txEditDraft.payment_method}
                        onChange={(e) => {
                          const next = e.target.value as PaymentMethod;
                          setTxEditDraft({
                            ...txEditDraft,
                            payment_method: next,
                            is_unsecured_debt: next === "credit_card",
                          });
                        }}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {PAYMENT_METHODS.map((pm) => (
                          <option key={pm.value} value={pm.value}>
                            {pm.label}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label={`Edit account for ${tx.merchant || "Expense"}`}
                        value={txEditDraft.payment_account_id}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          const matched = accounts.find((a) => a.id === nextId);
                          if (matched) {
                            setTxEditDraft({
                              ...txEditDraft,
                              payment_account_id: nextId,
                              payment_method: accountTypeToPaymentMethod(matched.account_type),
                              is_unsecured_debt: matched.account_type === "credit_card",
                            });
                          } else {
                            setTxEditDraft({ ...txEditDraft, payment_account_id: nextId });
                          }
                        }}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="">No Account</option>
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                      <input
                        aria-label={`Edit notes for ${tx.merchant || "Expense"}`}
                        type="text"
                        placeholder="Notes"
                        value={txEditDraft.notes}
                        onChange={(e) => setTxEditDraft({ ...txEditDraft, notes: e.target.value })}
                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={txEditDraft.is_unsecured_debt}
                          onChange={(e) =>
                            setTxEditDraft({
                              ...txEditDraft,
                              is_unsecured_debt: e.target.checked,
                            })
                          }
                        />
                        Unsecured debt
                      </label>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!onUpdateTransaction || !txEditDraft.amount) return;
                            const ok = await onUpdateTransaction(tx.id, {
                              category_id: txEditDraft.category_id || null,
                              payment_account_id: txEditDraft.payment_account_id || null,
                              date: txEditDraft.date,
                              amount: txEditDraft.amount,
                              merchant: txEditDraft.merchant.trim(),
                              payment_method: txEditDraft.payment_method,
                              is_unsecured_debt: txEditDraft.is_unsecured_debt,
                              notes: txEditDraft.notes.trim(),
                            });
                            if (ok) {
                              setEditingTxId(null);
                              setTxEditDraft(null);
                            }
                          }}
                          className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                        >
                          Save Transaction
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTxId(null);
                            setTxEditDraft(null);
                          }}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </li>
                );
              }

              return (
                <li key={tx.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-slate-800">{tx.merchant || "Expense"}</span>
                    <span className="text-xs text-slate-500">{tx.date}</span>
                    {matchedCatName && (
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] text-emerald-700">
                        {matchedCatName}
                      </span>
                    )}
                    {tx.payment_method && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] capitalize text-slate-600">
                        {tx.payment_method.replaceAll("_", " ")}
                      </span>
                    )}
                    {linkedAcc && (
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] text-indigo-700">
                        {linkedAcc.name}
                      </span>
                    )}
                    {tx.is_unsecured_debt && (
                      <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700">
                        unsecured debt
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-900">
                      {formatCurrency(tx.amount, currency)}
                    </span>
                    {onUpdateTransaction && (
                      <button
                        type="button"
                        disabled={!isAuthenticated}
                        onClick={() => {
                          setEditingTxId(tx.id);
                          setTxEditDraft({
                            category_id: matchedCat?.id ?? "",
                            payment_account_id: tx.payment_account_id ?? "",
                            date: tx.date,
                            amount: tx.amount,
                            merchant: tx.merchant,
                            payment_method: (tx.payment_method as PaymentMethod) || "debit",
                            is_unsecured_debt: tx.is_unsecured_debt,
                            notes: tx.notes,
                          });
                        }}
                        className="rounded border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Edit
                      </button>
                    )}
                    {onDeleteTransaction && (
                      <button
                        type="button"
                        disabled={!isAuthenticated}
                        onClick={() => void onDeleteTransaction(tx.id)}
                        className="rounded border border-red-200 px-2 py-0.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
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
      )}

      {/* Category × Spending Matrix Table (Day / Week / Month + Date Range) */}
      <CategorySpendingTable
        currency={currency}
        monthYear={monthYear}
        categories={plan?.categories ?? []}
        transactions={rangeTransactions ?? transactions}
        selectedRange={spendingRange}
        onRangeChange={onSpendingRangeChange}
      />

      {/* Plan Limits + Add Category Inputs + Progress Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CollapsibleCard
          cardId="spending-plan-limits"
          title={`Plan Limits & Categories (${monthYear})`}
          dataHelpTitle="Plan Limits & Surplus"
          dataHelp="Override monthly income or set daily/weekly spending caps. Unallocated Surplus is Effective Monthly Income minus all planned category amounts."
          bodyClassName="space-y-4"
          headerActions={
            <span className="font-mono text-xs text-emerald-700">
              Surplus: {formatCurrency(plan?.unallocated_surplus ?? "0.00", currency)}
            </span>
          }
        >

          <form
            onSubmit={(e) => void handleSaveSettings(e)}
            className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-4"
          >
            <input
              aria-label="Income Override Amount"
              type="number"
              step="any"
              min="0"
              placeholder="Income Override"
              value={incomeOverride}
              onChange={(e) => setIncomeOverride(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              aria-label="Daily Spending Limit"
              type="number"
              step="any"
              min="0"
              placeholder="Daily Limit"
              value={dailyLimit}
              onChange={(e) => setDailyLimit(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              aria-label="Weekly Spending Limit"
              type="number"
              step="any"
              min="0"
              placeholder="Weekly Limit"
              value={weeklyLimit}
              onChange={(e) => setWeeklyLimit(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={!isAuthenticated}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Save Limits
            </button>
          </form>

          <form
            onSubmit={(e) => void handleAddCategory(e)}
            className="grid grid-cols-1 gap-2 sm:grid-cols-4"
          >
            <AutocompleteInput
              aria-label="New Category Name"
              required
              placeholder="New category..."
              value={catName}
              onChange={setCatName}
              onFetchSuggestions={
                onFetchSuggestions ? (q) => onFetchSuggestions("category_name", q) : undefined
              }
              localSuggestions={activeCategories.map((c) => c.name)}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <select
              aria-label="New Category Type"
              value={catType}
              onChange={(e) => setCatType(e.target.value as CategoryType)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {CATEGORY_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <input
              aria-label="New Category Planned Amount"
              type="number"
              step="any"
              min="0"
              placeholder="Planned ($)"
              value={catAmount}
              onChange={(e) => setCatAmount(e.target.value)}
              className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={!isAuthenticated || !plan}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              Add Category
            </button>
          </form>
        </CollapsibleCard>

        <div
          data-help-title="Allocation vs Actual Chart"
          data-help="Compares your planned category totals (Fixed, Variable, Debt, Savings) against actual recorded spending in this month."
        >
          <BarChartCard
            title={`Plan vs Spent (${monthYear})`}
            currency={currency}
            data={allocationBars}
            emptyMessage="No spending data yet."
          />
        </div>
      </div>

      {/* Categories List at the Bottom with Low-Friction Batch Tools */}
      <CollapsibleCard
        cardId="spending-categories-list"
        className="sm:p-6"
        title={`Spending Plan Categories for ${monthYear} (${activeCategories.length})`}
        titleClassName="text-lg font-semibold text-slate-900"
        headerActions={
          <div className="flex flex-wrap gap-2">
            {changedCategoryUpdates.length > 0 && (
              <button
                type="button"
                onClick={() => void handleSaveAllCategories()}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
              >
                Save All Changed ({changedCategoryUpdates.length})
              </button>
            )}
            <button
              type="button"
              disabled={!isAuthenticated || transactions.length === 0}
              onClick={() => void handleQuickFillFromActuals()}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Auto-Fill from Actuals
            </button>
            {onCopyPreviousMonthPlan && (
              <button
                type="button"
                disabled={!isAuthenticated}
                onClick={() => void onCopyPreviousMonthPlan()}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Copy Previous Month
              </button>
            )}
          </div>
        }
      >
        <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
          {activeCategories.map((cat) => {
            const draftAmount = editingAmounts[cat.id] ?? cat.planned_amount;
            const isEditingCat = editingCatId === cat.id && catEditDraft !== null;
            if (isEditingCat) {
              return (
                <li
                  key={cat.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-2.5 text-sm my-1"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      aria-label={`Edit name for ${cat.name}`}
                      type="text"
                      value={catEditDraft.name}
                      onChange={(e) => setCatEditDraft({ ...catEditDraft, name: e.target.value })}
                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                    />
                    <select
                      aria-label={`Edit type for ${cat.name}`}
                      value={catEditDraft.type}
                      onChange={(e) =>
                        setCatEditDraft({ ...catEditDraft, type: e.target.value as CategoryType })
                      }
                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs"
                    >
                      {CATEGORY_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label={`Edit planned amount for ${cat.name}`}
                      type="number"
                      step="any"
                      min="0"
                      value={catEditDraft.planned_amount}
                      onChange={(e) =>
                        setCatEditDraft({ ...catEditDraft, planned_amount: e.target.value })
                      }
                      className="w-28 rounded-md border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!catEditDraft.name.trim()) return;
                        const ok = await onUpdateCategory(cat.id, {
                          name: catEditDraft.name.trim(),
                          type: catEditDraft.type,
                          planned_amount: catEditDraft.planned_amount || "0.00",
                        });
                        if (ok) {
                          setEditingCatId(null);
                          setCatEditDraft(null);
                        }
                      }}
                      className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Save Category
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCatId(null);
                        setCatEditDraft(null);
                      }}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                    >
                      Cancel
                    </button>
                  </div>
                </li>
              );
            }
            return (
              <li
                key={cat.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div className="flex items-center gap-2">
                  <span className="font-medium text-slate-800">{cat.name}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500">
                    {cat.type}
                  </span>
                  {!cat.is_system_template && (
                    <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] text-indigo-700">
                      custom
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    aria-label={`Planned amount for ${cat.name}`}
                    type="number"
                    step="any"
                    min="0"
                    value={draftAmount}
                    onChange={(e) =>
                      setEditingAmounts((prev) => ({ ...prev, [cat.id]: e.target.value }))
                    }
                    className="w-28 rounded-md border border-slate-300 px-2 py-1 text-right font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateCategory(cat.id, { planned_amount: draftAmount || "0.00" })
                    }
                    className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    disabled={!isAuthenticated}
                    onClick={() => {
                      setEditingCatId(cat.id);
                      setCatEditDraft({
                        name: cat.name,
                        type: cat.type,
                        planned_amount: draftAmount,
                      });
                    }}
                    className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={!isAuthenticated}
                    title="Marks category inactive for your account while preserving past transaction history"
                    onClick={() => void onDeleteCategory(cat.id)}
                    className="rounded border border-red-200 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    Remove
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        {archivedCategories.length > 0 && (
          <div className="mt-4 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setShowInactiveCategories((v) => !v)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
            >
              {showInactiveCategories ? "Hide" : "Show"} Inactive Categories (
              {archivedCategories.length})
            </button>
            {showInactiveCategories && (
              <ul className="mt-2 divide-y divide-slate-100 text-xs">
                {archivedCategories.map((cat) => (
                  <li key={cat.id} className="flex items-center justify-between py-2">
                    <div className="flex items-center gap-2 text-slate-500">
                      <span className="font-medium line-through">{cat.name}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">
                        {cat.type}
                      </span>
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800">
                        inactive
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={!isAuthenticated}
                      onClick={() => void onUpdateCategory(cat.id, { is_archived: false })}
                      className="rounded border border-emerald-300 bg-white px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                    >
                      Restore
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CollapsibleCard>
      {/* Merge / Clean Up Merchant & Payee Names */}
      {onLoadMerchants && onMergeMerchants && (
        <MerchantMergePanel
          isAuthenticated={isAuthenticated}
          onLoadMerchants={onLoadMerchants}
          onMergeMerchants={onMergeMerchants}
        />
      )}
    </div>
  );
}
