"use client";
/**
 * Purpose: Interactive multi-module Money Plan workbench orchestrating themes, auth, income, spending plans, debts, PRG, wealth, recovery, and sponsor oversight.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/DomainWorkbench.test.tsx
 * Invariants: Persists only bearer token and theme preferences in browser storage; auto-dismisses alerts after 7 seconds; never resets forms on error.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildExcelWorkbookXml,
  buildFinancialReportSheets,
  buildPdfDocument,
  buildTextReport,
  triggerDownload,
} from "../lib/exporters";
import { getCurrentMonthYear } from "../lib/format";
import {
  applyThemeAttributes,
  isColorMode,
  isThemeId,
  MODE_STORAGE_KEY,
  THEME_STORAGE_KEY,
  type ColorMode,
  type ThemeId,
} from "../lib/themes";
import { ApiError, MoneyPlanApiClient } from "../services/apiClient";
import type {
  AISettingsRead,
  AISettingsUpdate,
  AIWarmupRead,
  AmortizationSchedule,
  BudgetCategoryCreate,
  BudgetCategoryUpdate,
  CreditScoreCreate,
  CreditScoreRead,
  CreditScoreUpdate,
  DebtCreate,
  DebtInterestCreate,
  DebtPaymentCreate,
  DebtRead,
  DebtUpdate,
  GigJobCreate,
  GigJobRead,
  GigJobUpdate,
  GrowthProjection,
  IncomeSourceCreate,
  IncomeSourceRead,
  IncomeSourceUpdate,
  InvestmentHoldingCreate,
  InvestmentHoldingRead,
  InvestmentHoldingUpdate,
  InvestmentSnapshotCreate,
  MerchantMergeRequest,
  MerchantMergeResult,
  MerchantSummaryItem,
  MonthlyCashFlowSummary,
  MonthlySeriesResponse,
  NetWorthSnapshot,
  NotepadRead,
  PaycheckCreate,
  PaycheckRead,
  PaycheckUpdate,
  PaymentAccountCreate,
  PaymentAccountRead,
  PaymentAccountUpdate,
  PdfReportRequest,
  PrgExportResponse,
  ReceiptConfirmRequest,
  ReceiptRead,
  RecurringPaymentCreate,
  RecurringPaymentLogRequest,
  RecurringPaymentRead,
  RecurringPaymentUpdate,
  RolloverStrategy,
  SavingsContributionCreate,
  SavingsGoalCreate,
  SavingsGoalRead,
  SavingsGoalUpdate,
  ShortfallForecastRequest,
  ShortfallForecastResponse,
  SolvencySummary,
  SpendingPlanRead,
  SpendingPlanUpsert,
  SponsorInviteCreate,
  SponsorLinkRead,
  SponsorPermissionsUpdate,
  SponsorViewSummary,
  StreakSummary,
  SuggestionField,
  SuggestionItem,
  SurplusAllocationPlan,
  SurplusAllocationRequest,
  TargetDateSolution,
  TransactionCreate,
  TransactionRead,
  TransactionUpdate,
  TriggerLogCreate,
  TriggerLogRead,
  TriggerLogUpdate,
  TriggerPatternSummary,
  UserRead,
  WhatIfDeltaRequest,
  WhatIfDeltaResult,
} from "../types/api";
import { AccountsPanel } from "./AccountsPanel";
import { AuthModal, type AuthFormValues } from "./AuthModal";
import { DebtsPanel } from "./DebtsPanel";
import { HelpButton, HelpOverlay } from "./HelpOverlay";
import { IncomePanel } from "./IncomePanel";
import { NotepadPanel } from "./NotepadPanel";
import { OverviewCards } from "./OverviewCards";
import { OverviewDashboard } from "./OverviewDashboard";
import { PaymentCalendarPanel } from "./PaymentCalendarPanel";
import { PressureReliefPanel } from "./PressureReliefPanel";
import { RecoveryPanel } from "./RecoveryPanel";
import { SettingsModal } from "./SettingsModal";
import { SpendingPlanPanel } from "./SpendingPlanPanel";
import { SponsorPanel } from "./SponsorPanel";
import { TopNavbar, type AuthModalMode, type NavTab } from "./TopNavbar";
import { WealthPanel } from "./WealthPanel";

export const ALERT_DISMISS_MS = 7000;
export const AUTH_TOKEN_STORAGE_KEY = "money_plan_auth_token";

type TabId =
  | "overview"
  | "income"
  | "spending"
  | "calendar"
  | "accounts"
  | "debts"
  | "pressure-relief"
  | "wealth"
  | "recovery"
  | "sponsor"
  | "notes";

interface AlertState {
  id: number;
  kind: "error" | "warning" | "status";
  message: string;
}

const TABS: Array<NavTab & { id: TabId; title: string }> = [
  { id: "overview", label: "Overview", title: "Overview" },
  { id: "income", label: "Income", title: "Flexible Income" },
  { id: "spending", label: "Outflow", title: "Outflow & Spending Plan" },
  { id: "calendar", label: "Calendar", title: "Payment Calendar" },
  { id: "accounts", label: "Accounts", title: "Accounts & Cards" },
  { id: "debts", label: "Debts", title: "Debts & Cards" },
  { id: "pressure-relief", label: "PRG", title: "Pressure Relief & PRG" },
  { id: "wealth", label: "Wealth", title: "Savings & Wealth" },
  { id: "recovery", label: "Recovery", title: "Recovery Suite" },
  { id: "sponsor", label: "Sponsor", title: "Sponsor Sharing" },
  { id: "notes", label: "Notes", title: "Personal Notepad" },
];

const PAGE_HELP_SUMMARY: Record<TabId, string> = {
  overview: "High-level snapshot of your money, diverging income vs outflow chart, past/future multi-metric graphs, date-range reports, and HTML-to-PDF/Excel/TXT exports.",
  income: "Log paychecks and gig work, compare normalized monthly baselines vs actual cash received, and check weekly shortfalls.",
  spending: "Log expenses and make debt/card payments, scan receipts, compare income vs outflow, and manage category budgets.",
  calendar: "Track recurring monthly bills and paycheck set-aside amounts on a visual calendar, and log bills paid or paychecks received in one click.",
  accounts: "View bank accounts, credit cards, lines of credit, and cash wallets grouped by type—reconciled automatically with Debts.",
  debts: "Track unsecured debts, edit balances/APRs, add monthly interest, view complete payment & card-charge history, and see payoff curves.",
  "pressure-relief": "Complete Pressure Relief Group meeting sheet with solvency, debt portfolio, rollover simulation, target-date solver, and exports.",
  wealth: "Track your Prudent Reserve and savings goals, split unallocated surplus, and forecast compound investment growth.",
  recovery: "Record daily zero-debting commitments, monitor streaks, and spot emotional spending triggers.",
  sponsor: "Share read-only progress summaries with a sponsor using revocable invite tokens and per-section privacy toggles.",
  notes: "A persistent private scratchpad saved per user account with auto-save and plain-text export.",
};

export interface UpcomingCalendarEvent {
  id: string;
  name: string;
  amount: string;
  dateIso: string;
  monthYear: string;
  day: number;
  daysAway: number;
  autopay: boolean;
}

export function findUpcomingCalendarEvents(
  payments: RecurringPaymentRead[],
  transactions: TransactionRead[],
  now: Date = new Date(),
  windowDays: number = 5,
): UpcomingCalendarEvent[] {
  const startUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const out: UpcomingCalendarEvent[] = [];
  const active = payments.filter((p) => p.is_active);
  if (active.length === 0) return out;

  for (let offset = 0; offset <= windowDays; offset += 1) {
    const dt = new Date(startUtc + offset * 86_400_000);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const daysInMo = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    const dateIso = `${ym}-${String(d).padStart(2, "0")}`;

    for (const p of active) {
      const clampedDue = Math.min(Math.max(1, p.due_day), daysInMo);
      if (clampedDue !== d) continue;
      const prefix = `recurring_id:${p.id}`;
      const alreadyPaid = transactions.some(
        (tx) => tx.notes.startsWith(prefix) && tx.date.startsWith(ym),
      );
      if (alreadyPaid) continue;
      out.push({
        id: `${p.id}-${dateIso}`,
        name: p.name,
        amount: p.amount,
        dateIso,
        monthYear: ym,
        day: d,
        daysAway: offset,
        autopay: p.autopay,
      });
    }
  }
  return out;
}

function monthDateRange(monthYear: string): { startDate: string; endDate: string } {
  const [yStr, mStr] = monthYear.split("-");
  let year = Number(yStr);
  let month = Number(mStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    const now = new Date();
    year = now.getFullYear();
    month = now.getMonth() + 1;
  }
  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, "0");
  const dd = String(lastDay).padStart(2, "0");
  return { startDate: `${year}-${mm}-01`, endDate: `${year}-${mm}-${dd}` };
}

function previousMonthYear(monthYear: string): string {
  const [yStr, mStr] = monthYear.split("-");
  const now = new Date();
  let year = Number(yStr) || now.getFullYear();
  let month = (Number(mStr) || now.getMonth() + 1) - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (value !== null) {
      window.localStorage.setItem(key, value);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota/privacy restrictions
  }
}

export interface DomainWorkbenchProps {
  apiBaseUrl?: string;
}

export function DomainWorkbench({ apiBaseUrl }: DomainWorkbenchProps) {
  const client = useMemo(() => new MoneyPlanApiClient(apiBaseUrl), [apiBaseUrl]);
  const alertSeqRef = useRef<number>(0);
  const refreshSeqRef = useRef<number>(0);

  const [theme, setTheme] = useState<ThemeId>("slate");
  const [colorMode, setColorMode] = useState<ColorMode>("light");
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [monthYear, setMonthYear] = useState<string>(() => getCurrentMonthYear());
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>("login");
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState<boolean>(false);
  const [aiSettings, setAiSettings] = useState<AISettingsRead | null>(null);
  const [helpMode, setHelpMode] = useState<boolean>(false);
  const [user, setUser] = useState<UserRead | null>(null);
  const [alert, setAlert] = useState<AlertState | null>(null);

  // Domain state
  const [incomeSources, setIncomeSources] = useState<IncomeSourceRead[]>([]);
  const [paychecks, setPaychecks] = useState<PaycheckRead[]>([]);
  const [gigJobs, setGigJobs] = useState<GigJobRead[]>([]);
  const [cashFlow, setCashFlow] = useState<MonthlyCashFlowSummary | null>(null);
  const [shortfallForecast, setShortfallForecast] = useState<ShortfallForecastResponse | null>(
    null,
  );
  const [plan, setPlan] = useState<SpendingPlanRead | null>(null);
  const [transactions, setTransactions] = useState<TransactionRead[]>([]);
  const [spendingRange, setSpendingRange] = useState<{ startDate: string; endDate: string } | null>(
    null,
  );
  const spendingRangeRef = useRef<{ startDate: string; endDate: string } | null>(null);
  const [rangeTransactions, setRangeTransactions] = useState<TransactionRead[] | null>(null);
  const [accounts, setAccounts] = useState<PaymentAccountRead[]>([]);
  const [pendingReceipt, setPendingReceipt] = useState<ReceiptRead | null>(null);
  const [debts, setDebts] = useState<DebtRead[]>([]);
  const [debtTransactions, setDebtTransactions] = useState<TransactionRead[]>([]);
  const [creditScores, setCreditScores] = useState<CreditScoreRead[]>([]);
  const [recurringPayments, setRecurringPayments] = useState<RecurringPaymentRead[]>([]);
  const [upcomingCalendarBanner, setUpcomingCalendarBanner] = useState<UpcomingCalendarEvent[]>([]);
  const [upcomingAlertDismissed, setUpcomingAlertDismissed] = useState<boolean>(false);
  const [calendarFocusedDay, setCalendarFocusedDay] = useState<number | null>(null);
  const [solvency, setSolvency] = useState<SolvencySummary | null>(null);
  const [amortization, setAmortization] = useState<AmortizationSchedule | null>(null);
  const [targetSolution, setTargetSolution] = useState<TargetDateSolution | null>(null);
  const [whatIfResult, setWhatIfResult] = useState<WhatIfDeltaResult | null>(null);
  const [prg, setPrg] = useState<PrgExportResponse | null>(null);
  const [netWorth, setNetWorth] = useState<NetWorthSnapshot | null>(null);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoalRead[]>([]);
  const [surplusPlan, setSurplusPlan] = useState<SurplusAllocationPlan | null>(null);
  const [investments, setInvestments] = useState<InvestmentHoldingRead[]>([]);
  const [growthProjection, setGrowthProjection] = useState<GrowthProjection | null>(null);
  const [streaks, setStreaks] = useState<StreakSummary | null>(null);
  const [triggers, setTriggers] = useState<TriggerLogRead[]>([]);
  const [triggerSummary, setTriggerSummary] = useState<TriggerPatternSummary | null>(null);
  const [triggerWindowDays, setTriggerWindowDays] = useState<number>(30);
  const [sponsorLinks, setSponsorLinks] = useState<SponsorLinkRead[]>([]);
  const [sponsorSummary, setSponsorSummary] = useState<SponsorViewSummary | null>(null);
  const [notepad, setNotepad] = useState<NotepadRead | null>(null);

  const showAlert = useCallback((kind: AlertState["kind"], message: string): void => {
    alertSeqRef.current += 1;
    setAlert({ id: alertSeqRef.current, kind, message });
  }, []);

  const reportError = useCallback(
    (err: unknown): void => {
      showAlert("error", err instanceof ApiError ? `${err.code}: ${err.message}` : String(err));
    },
    [showAlert],
  );

  // Hydrate & apply theme + light/dark mode
  useEffect(() => {
    const savedTheme = readStorage(THEME_STORAGE_KEY);
    const savedMode = readStorage(MODE_STORAGE_KEY);
    const initialTheme: ThemeId = isThemeId(savedTheme) ? savedTheme : "slate";
    const initialMode: ColorMode = isColorMode(savedMode) ? savedMode : "light";
    setTheme(initialTheme);
    setColorMode(initialMode);
    applyThemeAttributes(initialTheme, initialMode);
  }, []);

  const applyUserPreferences = useCallback((u: UserRead): void => {
    const nextTheme: ThemeId = isThemeId(u.theme ?? null) ? (u.theme as ThemeId) : "slate";
    const nextMode: ColorMode = isColorMode(u.color_mode ?? null)
      ? (u.color_mode as ColorMode)
      : "light";
    setTheme(nextTheme);
    setColorMode(nextMode);
    writeStorage(THEME_STORAGE_KEY, nextTheme);
    writeStorage(MODE_STORAGE_KEY, nextMode);
    applyThemeAttributes(nextTheme, nextMode);
  }, []);

  function handleThemeChange(nextTheme: ThemeId): void {
    setTheme(nextTheme);
    writeStorage(THEME_STORAGE_KEY, nextTheme);
    applyThemeAttributes(nextTheme, colorMode);
    if (user) {
      void client.updatePreferences({ theme: nextTheme }).then((updated) => {
        setUser(updated);
      }).catch(() => {
        // Keep local preference even if offline
      });
    }
  }

  function handleToggleColorMode(): void {
    const nextMode: ColorMode = colorMode === "dark" ? "light" : "dark";
    setColorMode(nextMode);
    writeStorage(MODE_STORAGE_KEY, nextMode);
    applyThemeAttributes(theme, nextMode);
    if (user) {
      void client.updatePreferences({ color_mode: nextMode }).then((updated) => {
        setUser(updated);
      }).catch(() => {
        // Keep local preference even if offline
      });
    }
  }

  useEffect(() => {
    if (!alert) return;
    const timer = setTimeout(() => {
      setAlert((current) => (current?.id === alert.id ? null : current));
    }, ALERT_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [alert]);

  const refreshDashboard = useCallback(
    async (targetMonth: string, trigWindow: number = triggerWindowDays): Promise<void> => {
      refreshSeqRef.current += 1;
      const reqSeq = refreshSeqRef.current;
      const { startDate, endDate } = monthDateRange(targetMonth);
      const activeCustomRange = spendingRangeRef.current;
      const [
        cfRes,
        sourcesRes,
        paychecksRes,
        gigsRes,
        planRes,
        txRes,
        customRangeTxRes,
        accountsRes,
        debtsRes,
        debtTxRes,
        creditScoresRes,
        recurringRes,
        solvRes,
        nwRes,
        goalsRes,
        invRes,
        projRes,
        stRes,
        trigsRes,
        trigSumRes,
        linksRes,
        notepadRes,
        aiSettingsRes,
      ] = await Promise.allSettled([
        client.getMonthlyCashFlow(targetMonth),
        client.listIncomeSources(),
        client.listPaychecks(targetMonth),
        client.listGigJobs(targetMonth),
        client.upsertSpendingPlan(targetMonth),
        client.listTransactions(startDate, endDate),
        activeCustomRange
          ? client.listTransactions(activeCustomRange.startDate, activeCustomRange.endDate)
          : Promise.resolve(null),
        client.listAccounts(true),
        client.listDebts(true),
        client.listDebtTransactions(),
        client.listCreditScores(),
        client.listRecurringPayments(true),
        client.getSolvency(targetMonth),
        client.getNetWorth(),
        client.listSavingsGoals(),
        client.listInvestments(),
        client.forecastInvestments(10),
        client.getStreaks(targetMonth),
        client.listTriggers(trigWindow),
        client.getTriggerSummary(trigWindow),
        client.listSponsorLinks(),
        client.getNotepad(),
        client.getAISettings(),
      ]);

      if (reqSeq !== refreshSeqRef.current) return;

      if (cfRes.status === "fulfilled") setCashFlow(cfRes.value);
      if (sourcesRes.status === "fulfilled") setIncomeSources(sourcesRes.value);
      if (paychecksRes.status === "fulfilled") setPaychecks(paychecksRes.value);
      if (gigsRes.status === "fulfilled") setGigJobs(gigsRes.value);
      if (planRes.status === "fulfilled") setPlan(planRes.value);
      const latestTxs =
        txRes.status === "fulfilled" && Array.isArray(txRes.value) ? txRes.value : [];
      if (txRes.status === "fulfilled" && Array.isArray(txRes.value)) {
        setTransactions(txRes.value);
      }
      if (!activeCustomRange) {
        setRangeTransactions(null);
      } else if (
        customRangeTxRes.status === "fulfilled" &&
        Array.isArray(customRangeTxRes.value)
      ) {
        setRangeTransactions(customRangeTxRes.value);
      }
      if (accountsRes.status === "fulfilled" && Array.isArray(accountsRes.value)) {
        setAccounts(accountsRes.value);
      }
      if (debtTxRes.status === "fulfilled" && Array.isArray(debtTxRes.value)) {
        setDebtTransactions(debtTxRes.value);
      }
      if (creditScoresRes.status === "fulfilled" && Array.isArray(creditScoresRes.value)) {
        setCreditScores(creditScoresRes.value);
      }
      if (recurringRes.status === "fulfilled" && Array.isArray(recurringRes.value)) {
        setRecurringPayments(recurringRes.value);
        setUpcomingCalendarBanner(findUpcomingCalendarEvents(recurringRes.value, latestTxs));
      }
      if (debtsRes.status === "fulfilled") {
        setDebts(debtsRes.value);
        const activeDebts = debtsRes.value.filter((d) => d.status === "active");
        if (activeDebts.length > 0) {
          try {
            const sched = await client.simulateAmortization("avalanche");
            if (reqSeq !== refreshSeqRef.current) return;
            setAmortization(sched);
          } catch {
            if (reqSeq !== refreshSeqRef.current) return;
            setAmortization(null);
          }
        } else {
          setAmortization(null);
        }
      }
      if (solvRes.status === "fulfilled") setSolvency(solvRes.value);
      if (nwRes.status === "fulfilled") setNetWorth(nwRes.value);
      if (goalsRes.status === "fulfilled") setSavingsGoals(goalsRes.value);
      if (invRes.status === "fulfilled") setInvestments(invRes.value);
      if (projRes.status === "fulfilled") setGrowthProjection(projRes.value);
      if (stRes.status === "fulfilled") setStreaks(stRes.value);
      if (trigsRes.status === "fulfilled") setTriggers(trigsRes.value);
      if (trigSumRes.status === "fulfilled") setTriggerSummary(trigSumRes.value);
      if (linksRes.status === "fulfilled") setSponsorLinks(linksRes.value);
      if (notepadRes.status === "fulfilled") setNotepad(notepadRes.value);
      if (aiSettingsRes.status === "fulfilled") setAiSettings(aiSettingsRes.value);
    },
    [client, triggerWindowDays],
  );

  // Hydrate persisted bearer token and ensure active month matches local calendar month on mount
  useEffect(() => {
    const currentMonth = getCurrentMonthYear();
    setMonthYear((prev) => (prev === currentMonth ? prev : currentMonth));
    const saved = readStorage(AUTH_TOKEN_STORAGE_KEY);
    if (!saved) return;
    let cancelled = false;
    client.setToken(saved);
    void (async () => {
      try {
        const me = await client.getMe();
        if (cancelled) return;
        setUser(me);
        applyUserPreferences(me);
        setUpcomingAlertDismissed(false);
        await refreshDashboard(currentMonth);
      } catch {
        if (cancelled) return;
        client.setToken(null);
        writeStorage(AUTH_TOKEN_STORAGE_KEY, null);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  const handleFetchSuggestions = useCallback(
    async (field: SuggestionField, query: string): Promise<SuggestionItem[]> => {
      if (!user) return [];
      try {
        const res = await client.getSuggestions(field, query, 15);
        return res.items;
      } catch {
        return [];
      }
    },
    [client, user],
  );

  const handleCheckDuplicateTransaction = useCallback(
    async (date: string, amount: string, merchant: string): Promise<TransactionRead[]> => {
      if (!user || !date || !amount || !merchant.trim()) return [];
      try {
        const res = await client.findDuplicateTransactions(date, amount, merchant.trim());
        return Array.isArray(res) ? res : [];
      } catch {
        return [];
      }
    },
    [client, user],
  );

  const handleLoadMerchants = useCallback(async (): Promise<MerchantSummaryItem[]> => {
    if (!user) return [];
    try {
      return await client.listMerchants();
    } catch (err) {
      showAlert("error", err instanceof Error ? err.message : "Failed to load payees.");
      return [];
    }
  }, [client, user, showAlert]);

  const handleMergeMerchants = useCallback(
    async (payload: MerchantMergeRequest): Promise<MerchantMergeResult | null> => {
      if (!user) return null;
      try {
        const res = await client.mergeMerchants(payload);
        await refreshDashboard(monthYear);
        const parts = [`${res.transactions_updated} transaction${res.transactions_updated === 1 ? "" : "s"}`];
        if (res.recurring_updated > 0) {
          parts.push(
            `${res.recurring_updated} recurring bill${res.recurring_updated === 1 ? "" : "s"}`,
          );
        }
        showAlert("status", `Merged into "${res.target_name}" (${parts.join(", ")} updated).`);
        return res;
      } catch (err) {
        showAlert("error", err instanceof Error ? err.message : "Failed to merge payees.");
        return null;
      }
    },
    [client, user, monthYear, refreshDashboard, showAlert],
  );

  function handleOpenAuth(mode: AuthModalMode): void {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }

  function handleSignOut(): void {
    client.setToken(null);
    writeStorage(AUTH_TOKEN_STORAGE_KEY, null);
    setUser(null);
    setIncomeSources([]);
    setPaychecks([]);
    setGigJobs([]);
    setCashFlow(null);
    setShortfallForecast(null);
    setPlan(null);
    setTransactions([]);
    spendingRangeRef.current = null;
    setSpendingRange(null);
    setRangeTransactions(null);
    setAccounts([]);
    setPendingReceipt(null);
    setDebts([]);
    setDebtTransactions([]);
    setCreditScores([]);
    setRecurringPayments([]);
    setUpcomingCalendarBanner([]);
    setUpcomingAlertDismissed(false);
    setCalendarFocusedDay(null);
    setSolvency(null);
    setAmortization(null);
    setTargetSolution(null);
    setWhatIfResult(null);
    setPrg(null);
    setNetWorth(null);
    setSavingsGoals([]);
    setSurplusPlan(null);
    setInvestments([]);
    setGrowthProjection(null);
    setStreaks(null);
    setTriggers([]);
    setTriggerSummary(null);
    setSponsorLinks([]);
    setSponsorSummary(null);
    setNotepad(null);
    setAiSettings(null);
    setSettingsModalOpen(false);
    showAlert("status", "Signed out.");
  }

  function handleMonthChange(nextMonth: string): void {
    setMonthYear(nextMonth);
    spendingRangeRef.current = null;
    setSpendingRange(null);
    setRangeTransactions(null);
    setPrg(null);
    setSurplusPlan(null);
    if (user && /^\d{4}-\d{2}$/.test(nextMonth)) {
      void refreshDashboard(nextMonth)
        .then(() => showAlert("status", `Loaded data for ${nextMonth}.`))
        .catch(reportError);
    }
  }

  async function handleAuth(mode: AuthModalMode, values: AuthFormValues): Promise<void> {
    setAlert(null);
    setAuthSubmitting(true);
    try {
      const res =
        mode === "register"
          ? await client.register({
              email: values.email,
              display_name: values.displayName || "Member",
              password: values.password,
              role: values.role ?? "member",
              currency: values.currency ?? "CAD",
            })
          : await client.login(values.email, values.password);
      writeStorage(AUTH_TOKEN_STORAGE_KEY, res.access_token);
      setUser(res.user);
      applyUserPreferences(res.user);
      setUpcomingAlertDismissed(false);
      setAuthModalOpen(false);
      showAlert("status", `Signed in as ${res.user.display_name}`);
      await refreshDashboard(monthYear);
    } catch (err) {
      reportError(err);
    } finally {
      setAuthSubmitting(false);
    }
  }

  // ---- Income actions ----
  async function handleCreateIncomeSource(payload: IncomeSourceCreate): Promise<boolean> {
    try {
      await client.createIncomeSource(payload);
      await refreshDashboard(monthYear);
      showAlert("status", `Added income source "${payload.name}".`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateIncomeSource(
    sourceId: string,
    payload: IncomeSourceUpdate,
  ): Promise<boolean> {
    try {
      await client.updateIncomeSource(sourceId, payload);
      await refreshDashboard(monthYear);
      showAlert("status", "Income source updated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeleteIncomeSource(sourceId: string): Promise<boolean> {
    try {
      await client.deleteIncomeSource(sourceId);
      await refreshDashboard(monthYear);
      showAlert("status", "Income source deleted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleRecordPaycheck(payload: PaycheckCreate): Promise<boolean> {
    try {
      await client.recordPaycheck(payload);
      await refreshDashboard(monthYear);
      const enteredMonth = payload.pay_date ? payload.pay_date.slice(0, 7) : monthYear;
      showAlert(
        "status",
        /^\d{4}-\d{2}$/.test(enteredMonth) && enteredMonth !== monthYear
          ? `Paycheck recorded for ${enteredMonth}. Switch the top month selector to ${enteredMonth} to view it.`
          : "Paycheck recorded and totals updated.",
      );
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdatePaycheck(
    paycheckId: string,
    payload: PaycheckUpdate,
  ): Promise<boolean> {
    try {
      await client.updatePaycheck(paycheckId, payload);
      await refreshDashboard(monthYear);
      showAlert("status", "Paycheck updated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeletePaycheck(paycheckId: string): Promise<boolean> {
    try {
      await client.deletePaycheck(paycheckId);
      await refreshDashboard(monthYear);
      showAlert("status", "Paycheck deleted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleRecordGigJob(payload: GigJobCreate): Promise<boolean> {
    try {
      await client.recordGigJob(payload);
      await refreshDashboard(monthYear);
      const enteredMonth = payload.job_date ? payload.job_date.slice(0, 7) : monthYear;
      showAlert(
        "status",
        /^\d{4}-\d{2}$/.test(enteredMonth) && enteredMonth !== monthYear
          ? `Recorded gig work for ${enteredMonth}. Switch the top month selector to ${enteredMonth} to view it.`
          : `Recorded gig work (${payload.label || "Gig / Bit Work"}).`,
      );
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateGigJob(jobId: string, payload: GigJobUpdate): Promise<boolean> {
    try {
      await client.updateGigJob(jobId, payload);
      await refreshDashboard(monthYear);
      showAlert("status", "Gig entry updated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeleteGigJob(jobId: string): Promise<boolean> {
    try {
      await client.deleteGigJob(jobId);
      await refreshDashboard(monthYear);
      showAlert("status", "Gig entry deleted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleForecastShortfall(payload: ShortfallForecastRequest): Promise<boolean> {
    try {
      const res = await client.forecastShortfall(payload);
      setShortfallForecast(res);
      showAlert(
        res.has_shortfall ? "warning" : "status",
        res.has_shortfall
          ? "Shortfall detected against weekly expense baseline."
          : "Projected schedule covers weekly expense baseline.",
      );
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  // ---- Spending Plan actions ----
  async function handleUpdatePlanSettings(payload: SpendingPlanUpsert): Promise<boolean> {
    try {
      const updated = await client.upsertSpendingPlan(payload);
      setPlan(updated);
      showAlert("status", `Spending plan limits updated for ${payload.month_year}.`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleCreateCategory(payload: BudgetCategoryCreate): Promise<boolean> {
    try {
      await client.createCategory(payload);
      await refreshDashboard(monthYear);
      showAlert("status", `Added category "${payload.name}".`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateCategory(
    categoryId: string,
    payload: BudgetCategoryUpdate,
  ): Promise<boolean> {
    try {
      await client.updateCategory(categoryId, payload);
      await refreshDashboard(monthYear);
      showAlert("status", "Category updated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleBatchUpdateCategories(
    updates: Array<{ categoryId: string; planned_amount: string }>,
  ): Promise<boolean> {
    if (updates.length === 0) return true;
    try {
      await Promise.all(
        updates.map((u) => client.updateCategory(u.categoryId, { planned_amount: u.planned_amount })),
      );
      await refreshDashboard(monthYear);
      showAlert("status", `Saved ${updates.length} category budget(s).`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleCopyPreviousMonthPlan(): Promise<boolean> {
    if (!plan) return false;
    const prevMonth = previousMonthYear(monthYear);
    try {
      const prevPlan = await client.getSpendingPlan(prevMonth);
      const prevActive = prevPlan.categories.filter((c) => !c.is_archived);
      const currentActiveByName = new Map(
        plan.categories
          .filter((c) => !c.is_archived)
          .map((c) => [c.name.trim().toLowerCase(), c]),
      );

      const missingCategories = prevActive.filter(
        (c) => !currentActiveByName.has(c.name.trim().toLowerCase()),
      );
      const updates = prevActive
        .filter((c) => Number(c.planned_amount) > 0)
        .map((c) => {
          const matched = currentActiveByName.get(c.name.trim().toLowerCase());
          return matched ? { categoryId: matched.id, planned_amount: c.planned_amount } : null;
        })
        .filter((u): u is { categoryId: string; planned_amount: string } => u !== null);

      if (missingCategories.length === 0 && updates.length === 0) {
        showAlert("warning", `No custom categories or budgeted amounts found in ${prevMonth} to copy.`);
        return false;
      }

      await Promise.all([
        ...missingCategories.map((c) =>
          client.createCategory({
            plan_id: plan.id,
            name: c.name,
            type: c.type,
            planned_amount: c.planned_amount,
            sort_order: c.sort_order,
          }),
        ),
        ...updates.map((u) => client.updateCategory(u.categoryId, { planned_amount: u.planned_amount })),
      ]);
      await refreshDashboard(monthYear);
      const parts: string[] = [];
      if (missingCategories.length > 0) {
        parts.push(`${missingCategories.length} custom category(ies)`);
      }
      if (updates.length > 0) {
        parts.push(`${updates.length} category budget(s)`);
      }
      showAlert("status", `Copied ${parts.join(" and ")} from ${prevMonth}.`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeleteCategory(categoryId: string): Promise<boolean> {
    try {
      await client.deleteCategory(categoryId);
      await refreshDashboard(monthYear);
      showAlert("status", "Category marked inactive (history preserved).");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleCreateTransaction(payload: TransactionCreate): Promise<boolean> {
    try {
      await client.createTransaction(payload);
      await refreshDashboard(monthYear);
      const txMonth = payload.date ? payload.date.slice(0, 7) : monthYear;
      showAlert(
        "status",
        /^\d{4}-\d{2}$/.test(txMonth) && txMonth !== monthYear
          ? `Transaction recorded for ${txMonth}. Switch the top month selector to ${txMonth} to view it.`
          : "Transaction recorded.",
      );
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateTransaction(
    transactionId: string,
    payload: TransactionUpdate,
  ): Promise<boolean> {
    try {
      await client.updateTransaction(transactionId, payload);
      await refreshDashboard(monthYear);
      const txMonth = payload.date ? payload.date.slice(0, 7) : monthYear;
      showAlert(
        "status",
        /^\d{4}-\d{2}$/.test(txMonth) && txMonth !== monthYear
          ? `Transaction updated and moved to ${txMonth}. Switch the top month selector to ${txMonth} to view it.`
          : "Transaction updated.",
      );
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeleteTransaction(transactionId: string): Promise<boolean> {
    try {
      await client.deleteTransaction(transactionId);
      await refreshDashboard(monthYear);
      showAlert("status", "Transaction deleted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleExtractReceipt(fileName: string, contentBase64: string): Promise<boolean> {
    try {
      const receipt = await client.extractReceipt(fileName, plan?.id, contentBase64);
      setPendingReceipt(receipt);
      showAlert("status", "Receipt extracted. Review details and confirm to commit.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleConfirmReceipt(
    receiptId: string,
    payload: ReceiptConfirmRequest,
  ): Promise<boolean> {
    try {
      await client.confirmReceipt(receiptId, payload);
      setPendingReceipt(null);
      await refreshDashboard(monthYear);
      const txMonth = payload.date ? payload.date.slice(0, 7) : monthYear;
      showAlert(
        "status",
        /^\d{4}-\d{2}$/.test(txMonth) && txMonth !== monthYear
          ? `Receipt confirmed for ${txMonth}. Switch the top month selector to ${txMonth} to view it.`
          : "Receipt confirmed and committed to ledger.",
      );
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleSpendingRangeChange(startDate: string, endDate: string): Promise<void> {
    if (!user) return;
    const defaultBounds = monthDateRange(monthYear);
    const isDefaultMonthRange =
      startDate === defaultBounds.startDate && endDate === defaultBounds.endDate;
    if (isDefaultMonthRange) {
      spendingRangeRef.current = null;
      setSpendingRange(null);
      setRangeTransactions(null);
      return;
    }
    const nextRange = { startDate, endDate };
    spendingRangeRef.current = nextRange;
    setSpendingRange(nextRange);
    try {
      const list = await client.listTransactions(startDate, endDate);
      if (
        spendingRangeRef.current?.startDate === startDate &&
        spendingRangeRef.current?.endDate === endDate
      ) {
        setRangeTransactions(list);
      }
    } catch (err) {
      reportError(err);
    }
  }

  // ---- Payment Accounts & Cards actions ----
  async function handleCreateAccount(payload: PaymentAccountCreate): Promise<boolean> {
    try {
      await client.createAccount(payload);
      await refreshDashboard(monthYear);
      showAlert("status", `Added account "${payload.name}".`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateAccount(
    accountId: string,
    payload: PaymentAccountUpdate,
  ): Promise<boolean> {
    try {
      await client.updateAccount(accountId, payload);
      await refreshDashboard(monthYear);
      showAlert("status", "Account updated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeleteAccount(accountId: string): Promise<boolean> {
    try {
      await client.deleteAccount(accountId);
      await refreshDashboard(monthYear);
      showAlert("status", "Account deleted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  // ---- Debts & Pressure Relief actions ----
  async function handleCreateDebt(payload: DebtCreate): Promise<boolean> {
    try {
      const created = await client.createDebt(payload);
      await refreshDashboard(monthYear);
      if (Number(created.planned_payment) < Number(created.min_payment)) {
        showAlert(
          "warning",
          `Added "${created.creditor_name}". Note: Planned payment is below the minimum, which may affect credit score or incur fees.`,
        );
      } else {
        showAlert("status", `Added debt "${created.creditor_name}".`);
      }
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateDebt(debtId: string, payload: DebtUpdate): Promise<boolean> {
    try {
      const updated = await client.updateDebt(debtId, payload);
      await refreshDashboard(monthYear);
      if (Number(updated.planned_payment) < Number(updated.min_payment)) {
        showAlert(
          "warning",
          `Updated "${updated.creditor_name}". Note: Planned payment is below the minimum payment.`,
        );
      } else {
        showAlert("status", `Updated "${updated.creditor_name}".`);
      }
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleRecordDebtPayment(
    debtId: string,
    payload: DebtPaymentCreate,
  ): Promise<boolean> {
    try {
      const res = await client.recordDebtPayment(debtId, payload);
      await refreshDashboard(monthYear);
      showAlert(
        "status",
        res.debt.status === "paid_off"
          ? `Recorded payment—"${res.debt.creditor_name}" is now PAID OFF!`
          : `Recorded payment of ${res.amount_paid} toward "${res.debt.creditor_name}". New balance: ${res.new_balance}.`,
      );
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleAddDebtInterest(
    debtId: string,
    payload: DebtInterestCreate,
  ): Promise<boolean> {
    try {
      const res = await client.addDebtInterest(debtId, payload);
      await refreshDashboard(monthYear);
      showAlert(
        "warning",
        `Added ${res.interest_added} interest to "${res.debt.creditor_name}". New balance: ${res.new_balance}.`,
      );
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeleteDebt(debtId: string): Promise<boolean> {
    try {
      await client.deleteDebt(debtId);
      await refreshDashboard(monthYear);
      showAlert("status", "Debt account deleted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleCreateCreditScore(payload: CreditScoreCreate): Promise<boolean> {
    try {
      await client.createCreditScore(payload);
      setCreditScores(await client.listCreditScores());
      showAlert("status", `Recorded credit score (${payload.score}).`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateCreditScore(
    entryId: string,
    payload: CreditScoreUpdate,
  ): Promise<boolean> {
    try {
      await client.updateCreditScore(entryId, payload);
      setCreditScores(await client.listCreditScores());
      showAlert("status", "Credit score updated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeleteCreditScore(entryId: string): Promise<boolean> {
    try {
      await client.deleteCreditScore(entryId);
      setCreditScores(await client.listCreditScores());
      showAlert("status", "Credit score deleted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  // ---- Recurring Payment Calendar actions ----
  async function handleCreateRecurringPayment(payload: RecurringPaymentCreate): Promise<boolean> {
    try {
      await client.createRecurringPayment(payload);
      setRecurringPayments(await client.listRecurringPayments(true));
      showAlert("status", `Added recurring payment "${payload.name}".`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateRecurringPayment(
    paymentId: string,
    payload: RecurringPaymentUpdate,
  ): Promise<boolean> {
    try {
      await client.updateRecurringPayment(paymentId, payload);
      setRecurringPayments(await client.listRecurringPayments(true));
      showAlert("status", "Recurring payment updated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeleteRecurringPayment(paymentId: string): Promise<boolean> {
    try {
      await client.deleteRecurringPayment(paymentId);
      setRecurringPayments(await client.listRecurringPayments(true));
      showAlert("status", "Recurring payment deleted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleLogRecurringPaid(
    paymentId: string,
    payload: RecurringPaymentLogRequest,
  ): Promise<boolean> {
    try {
      const tx = await client.logRecurringPaymentPaid(paymentId, payload);
      await refreshDashboard(monthYear);
      showAlert("status", `Logged "${tx.merchant}" as paid for ${tx.date}.`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleSimulateRollover(
    strategy: RolloverStrategy,
    monthlyBudget?: string | null,
  ): Promise<boolean> {
    try {
      const sched = await client.simulateAmortization(strategy, monthlyBudget);
      setAmortization(sched);
      showAlert("status", `Simulated ${strategy} rollover: debt-free by ${sched.debt_free_date}.`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleSolveTargetDate(
    targetDate: string,
    strategy: RolloverStrategy,
  ): Promise<boolean> {
    try {
      const solution = await client.solveTargetDate(targetDate, strategy, monthYear);
      setTargetSolution(solution);
      showAlert("status", `Solved target date ${targetDate} payment plan.`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleSimulateWhatIf(payload: WhatIfDeltaRequest): Promise<boolean> {
    try {
      const res = await client.simulateWhatIf(payload);
      setWhatIfResult(res);
      showAlert("status", "What-if delta scenario simulated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleExportPrg(): Promise<boolean> {
    try {
      const res = await client.exportPrg(monthYear);
      setPrg(res);
      showAlert("status", "Generated Pressure Relief Group Markdown summary.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  // ---- Wealth actions ----
  async function handleCreateSavingsGoal(payload: SavingsGoalCreate): Promise<boolean> {
    try {
      await client.createSavingsGoal(payload);
      await refreshDashboard(monthYear);
      showAlert("status", `Created savings goal "${payload.name}".`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateSavingsGoal(
    goalId: string,
    payload: SavingsGoalUpdate,
  ): Promise<boolean> {
    try {
      await client.updateSavingsGoal(goalId, payload);
      await refreshDashboard(monthYear);
      showAlert("status", "Savings goal updated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeleteSavingsGoal(goalId: string): Promise<boolean> {
    try {
      await client.deleteSavingsGoal(goalId);
      await refreshDashboard(monthYear);
      showAlert("status", "Savings goal deleted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleRecordContribution(
    goalId: string,
    payload: SavingsContributionCreate,
  ): Promise<boolean> {
    try {
      await client.recordSavingsContribution(goalId, payload);
      await refreshDashboard(monthYear);
      showAlert("status", "Savings contribution recorded.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleAllocateSurplus(payload: SurplusAllocationRequest): Promise<boolean> {
    try {
      const res = await client.allocateSurplus(payload);
      setSurplusPlan(res);
      showAlert("status", "Calculated Spending Plan surplus allocation.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleCreateInvestment(payload: InvestmentHoldingCreate): Promise<boolean> {
    try {
      await client.createInvestment(payload);
      await refreshDashboard(monthYear);
      showAlert("status", `Added holding "${payload.ticker_or_label}".`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateInvestment(
    holdingId: string,
    payload: InvestmentHoldingUpdate,
  ): Promise<boolean> {
    try {
      await client.updateInvestment(holdingId, payload);
      await refreshDashboard(monthYear);
      showAlert("status", "Investment holding updated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeleteInvestment(holdingId: string): Promise<boolean> {
    try {
      await client.deleteInvestment(holdingId);
      await refreshDashboard(monthYear);
      showAlert("status", "Investment holding deleted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleRecordSnapshot(
    holdingId: string,
    payload: InvestmentSnapshotCreate,
  ): Promise<boolean> {
    try {
      await client.recordInvestmentSnapshot(holdingId, payload);
      await refreshDashboard(monthYear);
      showAlert("status", "Recorded investment valuation snapshot.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleForecastGrowth(years: number): Promise<boolean> {
    try {
      const proj = await client.forecastInvestments(years);
      setGrowthProjection(proj);
      showAlert("status", `Projected ${years}-year compound portfolio growth.`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  // ---- Recovery actions ----
  async function handleDailyCheckin(
    isAbstinent: boolean,
    reflectionNote: string,
  ): Promise<boolean> {
    try {
      await client.submitCheckin(isAbstinent, reflectionNote);
      const updated = await client.getStreaks(monthYear);
      setStreaks(updated);
      showAlert("status", "Daily zero-debting check-in recorded.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleLogTrigger(payload: TriggerLogCreate): Promise<boolean> {
    try {
      await client.logTrigger(payload);
      const [list, summary] = await Promise.all([
        client.listTriggers(triggerWindowDays),
        client.getTriggerSummary(triggerWindowDays),
      ]);
      setTriggers(list);
      setTriggerSummary(summary);
      showAlert("status", "Spending trigger logged.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateTrigger(
    triggerId: string,
    payload: TriggerLogUpdate,
  ): Promise<boolean> {
    try {
      await client.updateTrigger(triggerId, payload);
      const [list, summary] = await Promise.all([
        client.listTriggers(triggerWindowDays),
        client.getTriggerSummary(triggerWindowDays),
      ]);
      setTriggers(list);
      setTriggerSummary(summary);
      showAlert("status", "Trigger log updated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleDeleteTrigger(triggerId: string): Promise<boolean> {
    try {
      await client.deleteTrigger(triggerId);
      const [list, summary] = await Promise.all([
        client.listTriggers(triggerWindowDays),
        client.getTriggerSummary(triggerWindowDays),
      ]);
      setTriggers(list);
      setTriggerSummary(summary);
      showAlert("status", "Trigger log deleted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleTriggerWindowChange(days: number): Promise<void> {
    setTriggerWindowDays(days);
    if (!user) return;
    try {
      const [list, summary] = await Promise.all([
        client.listTriggers(days),
        client.getTriggerSummary(days),
      ]);
      setTriggers(list);
      setTriggerSummary(summary);
    } catch (err) {
      reportError(err);
    }
  }

  // ---- Sponsor actions ----
  async function handleCreateSponsorInvite(payload: SponsorInviteCreate): Promise<boolean> {
    try {
      await client.createSponsorInvite(payload);
      setSponsorLinks(await client.listSponsorLinks());
      showAlert("status", "Sponsor invite token generated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleAcceptSponsorInvite(token: string): Promise<boolean> {
    try {
      await client.acceptSponsorInvite(token);
      setSponsorLinks(await client.listSponsorLinks());
      showAlert("status", "Sponsor invite accepted.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleUpdateSponsorPermissions(
    linkId: string,
    payload: SponsorPermissionsUpdate,
  ): Promise<boolean> {
    try {
      await client.updateSponsorPermissions(linkId, payload);
      setSponsorLinks(await client.listSponsorLinks());
      showAlert("status", "Sponsor sharing permissions updated.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleRevokeSponsorLink(linkId: string): Promise<boolean> {
    try {
      await client.revokeSponsorLink(linkId);
      setSponsorLinks(await client.listSponsorLinks());
      setSponsorSummary(null);
      showAlert("status", "Sponsor link revoked.");
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleLoadSponseeSummary(sponseeId: string): Promise<boolean> {
    try {
      const summary = await client.getSponseeSummary(sponseeId, monthYear);
      setSponsorSummary(summary);
      showAlert("status", `Loaded redacted summary for ${summary.sponsee_display_name}.`);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  const currency = "CAD";
  const debtPaymentsThisMonth = transactions.filter((tx) => tx.notes.startsWith("debt_id:"));
  const debtInterestThisMonth = transactions.filter((tx) => tx.notes.startsWith("debt_interest:"));

  const exportPayload = {
    monthYear,
    currency,
    displayName: user?.display_name,
    cashFlow,
    incomeSources,
    paychecks,
    gigJobs,
    plan,
    transactions,
    accounts,
    debts,
    solvency,
    amortization,
    netWorth,
    savingsGoals,
    investments,
    growthProjection,
    streaks,
    triggerSummary,
  };

  const handleLoadMonthlySeries = useCallback(
    async (
      startMonth: string,
      endMonth: string,
      anchorMonth: string,
    ): Promise<MonthlySeriesResponse | null> => {
      if (!user) return null;
      try {
        return await client.getMonthlySeries(startMonth, endMonth, anchorMonth);
      } catch {
        return null;
      }
    },
    [client, user],
  );

  const handleLoadRangeTransactions = useCallback(
    async (startDate: string, endDate: string): Promise<TransactionRead[]> => {
      if (!user) return [];
      try {
        return await client.listTransactions(startDate, endDate);
      } catch {
        return [];
      }
    },
    [client, user],
  );

  const handleLoadRangeReportData = useCallback(
    async (
      startDate: string,
      endDate: string,
    ): Promise<{
      transactions: TransactionRead[];
      paychecks: PaycheckRead[];
      gigJobs: GigJobRead[];
    } | null> => {
      if (!user) return null;
      try {
        const [txs, pcs, gigs] = await Promise.all([
          client.listTransactions(startDate, endDate),
          client.listPaychecks(undefined, startDate, endDate),
          client.listGigJobs(undefined, startDate, endDate),
        ]);
        return { transactions: txs, paychecks: pcs, gigJobs: gigs };
      } catch {
        return null;
      }
    },
    [client, user],
  );

  const handleExportPdf = useCallback(
    async (payload: PdfReportRequest, filename: string): Promise<boolean> => {
      if (!user) return false;
      try {
        const pdfBytes = await client.generatePdfReport(payload);
        triggerDownload(filename, pdfBytes, "application/pdf");
        showAlert("status", `Exported PDF report (${filename}).`);
        return true;
      } catch (err) {
        reportError(err);
        return false;
      }
    },
    [client, user, showAlert, reportError],
  );

  function handleClickUpcomingAlert(event: UpcomingCalendarEvent): void {
    setCalendarFocusedDay(event.day);
    setActiveTab("calendar");
    setUpcomingAlertDismissed(true);
    if (event.monthYear !== monthYear) {
      handleMonthChange(event.monthYear);
    }
  }

  function handleDownloadPrgReport(format: "pdf" | "txt" | "excel"): void {
    const sheets = buildFinancialReportSheets(exportPayload, "all");
    const title = `Pressure Relief Group (PRG) Report — ${monthYear}`;
    const subtitle = `Currency: ${currency}${user ? ` | Member: ${user.display_name}` : ""}`;
    const baseName = `money-plan-prg-${monthYear}`;
    if (format === "excel") {
      triggerDownload(`${baseName}.xls`, buildExcelWorkbookXml(sheets), "application/vnd.ms-excel");
      showAlert("status", "Exported PRG Excel workbook.");
      return;
    }
    if (format === "pdf") {
      if (user) {
        void handleExportPdf(
          {
            title,
            subtitle,
            period_label: monthYear,
            currency,
            member_name: user.display_name,
            kpis: [
              {
                label: "Monthly Net Income",
                value: `$${cashFlow?.normalized_monthly_net_income ?? "0.00"}`,
                tone: "positive",
              },
              {
                label: "Total Unsecured Debt",
                value: `$${solvency?.total_debt_balance ?? "0.00"}`,
                tone: "danger",
              },
              {
                label: "Net Monthly Margin",
                value: `$${solvency?.net_monthly_margin ?? "0.00"}`,
                tone: "accent",
              },
              {
                label: "Unified Net Worth",
                value: `$${netWorth?.net_worth ?? "0.00"}`,
                tone: "neutral",
              },
            ],
            sheets,
          },
          `${baseName}.pdf`,
        ).then((ok) => {
          if (!ok) {
            triggerDownload(
              `${baseName}.pdf`,
              buildPdfDocument(title, subtitle, sheets),
              "application/pdf",
            );
          }
        });
        return;
      }
      triggerDownload(`${baseName}.pdf`, buildPdfDocument(title, subtitle, sheets), "application/pdf");
      showAlert("status", "Exported PRG PDF report.");
      return;
    }
    triggerDownload(`${baseName}.txt`, buildTextReport(title, subtitle, sheets), "text/plain;charset=utf-8");
    showAlert("status", "Exported PRG TXT report.");
  }

  async function handleSaveNotepad(content: string): Promise<boolean> {
    try {
      const saved = await client.saveNotepad(content);
      setNotepad(saved);
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleSaveAISettings(payload: AISettingsUpdate): Promise<boolean> {
    try {
      const saved = await client.updateAISettings(payload);
      setAiSettings(saved);
      showAlert(
        "status",
        saved.effective_provider === "vision_llm"
          ? `AI receipt settings saved (Vision AI: ${saved.ai_vision_model || "default model"}).`
          : "AI receipt settings saved (Mock / Demo extractor active).",
      );
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function handleWarmupAI(): Promise<AIWarmupRead | null> {
    try {
      const res = await client.warmupAIModel();
      showAlert("status", res.message);
      return res;
    } catch (err) {
      reportError(err);
      return null;
    }
  }

  return (
    <div data-component="domain-workbench" className="min-h-screen">
      <TopNavbar
        tabs={TABS}
        activeTab={activeTab}
        onSelectTab={(tabId) => setActiveTab(tabId as TabId)}
        monthYear={monthYear}
        onMonthChange={handleMonthChange}
        theme={theme}
        colorMode={colorMode}
        onThemeChange={handleThemeChange}
        onToggleColorMode={handleToggleColorMode}
        user={user}
        onOpenAuth={handleOpenAuth}
        onOpenSettings={() => setSettingsModalOpen(true)}
        onSignOut={handleSignOut}
      />

      {alert && (
        <div className="pointer-events-none fixed right-4 top-20 z-[60] w-full max-w-md px-4 sm:px-0">
          <div
            role={alert.kind === "error" || alert.kind === "warning" ? "alert" : "status"}
            aria-live={alert.kind === "error" ? "assertive" : "polite"}
            className={`pointer-events-auto flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm shadow-lg ${
              alert.kind === "error"
                ? "border-red-200 bg-red-50 text-red-700"
                : alert.kind === "warning"
                  ? "border-amber-200 bg-amber-50 text-amber-900"
                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            <span>{alert.message}</span>
            <button
              type="button"
              aria-label="Dismiss alert"
              onClick={() => setAlert(null)}
              className="rounded p-0.5 opacity-70 transition hover:opacity-100"
            >
              <span aria-hidden="true" className="text-base leading-none">
                &times;
              </span>
            </button>
          </div>
        </div>
      )}

      <AuthModal
        isOpen={authModalOpen}
        mode={authModalMode}
        isSubmitting={authSubmitting}
        onModeChange={setAuthModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSubmit={handleAuth}
      />

      <SettingsModal
        open={settingsModalOpen}
        isAuthenticated={Boolean(user)}
        settings={aiSettings}
        onClose={() => setSettingsModalOpen(false)}
        onSave={handleSaveAISettings}
        onWarmup={handleWarmupAI}
      />

      <HelpOverlay active={helpMode} onClose={() => setHelpMode(false)} />

      <main className="mx-auto max-w-[86rem] space-y-6 px-3 py-6 sm:px-4 lg:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              {TABS.find((t) => t.id === activeTab)?.title ?? "Overview"}
            </h1>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
              {monthYear}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!user && (
              <button
                type="button"
                onClick={() => handleOpenAuth("register")}
                className="hidden rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 sm:inline-block"
              >
                Get Started
              </button>
            )}
            <HelpButton
              active={helpMode}
              pageTitle={TABS.find((t) => t.id === activeTab)?.title ?? "Overview"}
              pageSummary={PAGE_HELP_SUMMARY[activeTab]}
              onToggle={() => setHelpMode((v) => !v)}
            />
          </div>
        </div>

        {/* 5-Day Upcoming Calendar Event Login Alert */}
        {user && !upcomingAlertDismissed && upcomingCalendarBanner.length > 0 && (
          <div
            role="alert"
            data-testid="upcoming-calendar-alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 shadow-xs"
          >
            <button
              type="button"
              onClick={() => handleClickUpcomingAlert(upcomingCalendarBanner[0]!)}
              className="flex-1 text-left transition hover:opacity-85"
            >
              <span className="font-semibold">
                Upcoming calendar event{upcomingCalendarBanner.length === 1 ? "" : "s"} in the next
                5 days:
              </span>{" "}
              <span>
                {upcomingCalendarBanner[0]!.name} (${upcomingCalendarBanner[0]!.amount}) due{" "}
                {upcomingCalendarBanner[0]!.daysAway === 0
                  ? "today"
                  : upcomingCalendarBanner[0]!.daysAway === 1
                    ? "tomorrow"
                    : `in ${upcomingCalendarBanner[0]!.daysAway} days (${upcomingCalendarBanner[0]!.dateIso})`}
                {upcomingCalendarBanner.length > 1
                  ? ` (+${upcomingCalendarBanner.length - 1} more)`
                  : ""}
                .{" "}
                <strong className="underline">Click to open in Calendar</strong>
              </span>
            </button>
            <button
              type="button"
              aria-label="Dismiss upcoming calendar alert"
              onClick={() => setUpcomingAlertDismissed(true)}
              className="rounded px-2 py-0.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top KPIs only on Overview, Sponsor, and PRG pages (non-collapsible) */}
        {(activeTab === "overview" ||
          activeTab === "sponsor" ||
          activeTab === "pressure-relief") && (
          <OverviewCards
            currency={currency}
            monthYear={monthYear}
            normalizedMonthlyIncome={cashFlow?.normalized_monthly_net_income ?? "0.00"}
            actualMonthlyIncome={cashFlow?.actual_monthly_income ?? "0.00"}
            netMonthlyCashFlow={cashFlow?.net_monthly_cash_flow ?? "0.00"}
            netWorth={netWorth?.net_worth ?? "0.00"}
            currentStreakDays={streaks?.current_streak_days ?? 0}
            debtFreeDate={amortization?.debt_free_date ?? null}
          />
        )}

        {activeTab === "overview" && (
          <OverviewDashboard
            data={exportPayload}
            onNavigateTab={(tab) => setActiveTab(tab)}
            onNotify={(msg) => showAlert("status", msg)}
            onLoadMonthlySeries={user ? handleLoadMonthlySeries : undefined}
            onLoadRangeTransactions={user ? handleLoadRangeTransactions : undefined}
            onLoadRangeReportData={user ? handleLoadRangeReportData : undefined}
            onExportPdf={user ? handleExportPdf : undefined}
          />
        )}

        {activeTab === "income" && (
          <IncomePanel
            currency={currency}
            monthYear={monthYear}
            isAuthenticated={Boolean(user)}
            sources={incomeSources}
            paychecks={paychecks}
            gigJobs={gigJobs}
            accounts={accounts}
            cashFlow={cashFlow}
            shortfallForecast={shortfallForecast}
            onCreateSource={handleCreateIncomeSource}
            onUpdateSource={handleUpdateIncomeSource}
            onDeleteSource={handleDeleteIncomeSource}
            onRecordPaycheck={handleRecordPaycheck}
            onUpdatePaycheck={handleUpdatePaycheck}
            onDeletePaycheck={handleDeletePaycheck}
            onRecordGigJob={handleRecordGigJob}
            onUpdateGigJob={handleUpdateGigJob}
            onDeleteGigJob={handleDeleteGigJob}
            onForecastShortfall={handleForecastShortfall}
            onFetchSuggestions={handleFetchSuggestions}
          />
        )}

        {activeTab === "spending" && (
          <SpendingPlanPanel
            currency={currency}
            monthYear={monthYear}
            isAuthenticated={Boolean(user)}
            plan={plan}
            cashFlow={cashFlow}
            accounts={accounts}
            debts={debts}
            transactions={transactions}
            rangeTransactions={rangeTransactions ?? undefined}
            spendingRange={spendingRange}
            onSpendingRangeChange={handleSpendingRangeChange}
            pendingReceipt={pendingReceipt}
            onUpdatePlanSettings={handleUpdatePlanSettings}
            onCreateCategory={handleCreateCategory}
            onUpdateCategory={handleUpdateCategory}
            onBatchUpdateCategories={handleBatchUpdateCategories}
            onCopyPreviousMonthPlan={handleCopyPreviousMonthPlan}
            onDeleteCategory={handleDeleteCategory}
            onCreateTransaction={handleCreateTransaction}
            onRecordDebtPayment={handleRecordDebtPayment}
            onUpdateTransaction={handleUpdateTransaction}
            onDeleteTransaction={handleDeleteTransaction}
            onExtractReceipt={handleExtractReceipt}
            onConfirmReceipt={handleConfirmReceipt}
            onFetchSuggestions={handleFetchSuggestions}
            onCheckDuplicateTransaction={handleCheckDuplicateTransaction}
            onLoadMerchants={handleLoadMerchants}
            onMergeMerchants={handleMergeMerchants}
            aiSettings={aiSettings}
            onOpenSettings={() => setSettingsModalOpen(true)}
            onWarmupAI={handleWarmupAI}
          />
        )}

        {activeTab === "calendar" && (
          <PaymentCalendarPanel
            currency={currency}
            monthYear={monthYear}
            isAuthenticated={Boolean(user)}
            payments={recurringPayments}
            transactions={transactions}
            categories={plan?.categories ?? []}
            accounts={accounts}
            incomeSources={incomeSources}
            cashFlow={cashFlow}
            paychecks={paychecks}
            gigJobs={gigJobs}
            focusedDay={calendarFocusedDay}
            onCreatePayment={handleCreateRecurringPayment}
            onUpdatePayment={handleUpdateRecurringPayment}
            onDeletePayment={handleDeleteRecurringPayment}
            onLogPaid={handleLogRecurringPaid}
            onRecordPaycheck={handleRecordPaycheck}
            onRecordGigJob={handleRecordGigJob}
            onFetchSuggestions={handleFetchSuggestions}
          />
        )}

        {activeTab === "accounts" && (
          <AccountsPanel
            currency={currency}
            monthYear={monthYear}
            isAuthenticated={Boolean(user)}
            accounts={accounts}
            transactions={transactions}
            onCreateAccount={handleCreateAccount}
            onUpdateAccount={handleUpdateAccount}
            onDeleteAccount={handleDeleteAccount}
            onFetchSuggestions={handleFetchSuggestions}
          />
        )}

        {activeTab === "debts" && (
          <DebtsPanel
            currency={currency}
            monthYear={monthYear}
            isAuthenticated={Boolean(user)}
            debts={debts}
            accounts={accounts}
            amortization={amortization}
            recentPayments={debtPaymentsThisMonth}
            recentInterestCharges={debtInterestThisMonth}
            debtTransactions={debtTransactions}
            creditScores={creditScores}
            onCreateDebt={handleCreateDebt}
            onUpdateDebt={handleUpdateDebt}
            onRecordPayment={handleRecordDebtPayment}
            onAddInterest={handleAddDebtInterest}
            onDeleteDebt={handleDeleteDebt}
            onCreateCreditScore={handleCreateCreditScore}
            onUpdateCreditScore={handleUpdateCreditScore}
            onDeleteCreditScore={handleDeleteCreditScore}
            onFetchSuggestions={handleFetchSuggestions}
          />
        )}

        {activeTab === "pressure-relief" && (
          <PressureReliefPanel
            currency={currency}
            monthYear={monthYear}
            isAuthenticated={Boolean(user)}
            cashFlow={cashFlow}
            plan={plan}
            debts={debts}
            solvency={solvency}
            amortization={amortization}
            netWorth={netWorth}
            savingsGoals={savingsGoals}
            streaks={streaks}
            triggerSummary={triggerSummary}
            targetSolution={targetSolution}
            whatIfResult={whatIfResult}
            prg={prg}
            onNavigateDebts={() => setActiveTab("debts")}
            onSimulateRollover={handleSimulateRollover}
            onSolveTargetDate={handleSolveTargetDate}
            onSimulateWhatIf={handleSimulateWhatIf}
            onExportPrg={handleExportPrg}
            onDownloadPrgReport={handleDownloadPrgReport}
          />
        )}

        {activeTab === "wealth" && (
          <WealthPanel
            currency={currency}
            monthYear={monthYear}
            isAuthenticated={Boolean(user)}
            netWorth={netWorth}
            savingsGoals={savingsGoals}
            surplusPlan={surplusPlan}
            investments={investments}
            growthProjection={growthProjection}
            onCreateSavingsGoal={handleCreateSavingsGoal}
            onUpdateSavingsGoal={handleUpdateSavingsGoal}
            onDeleteSavingsGoal={handleDeleteSavingsGoal}
            onRecordContribution={handleRecordContribution}
            onAllocateSurplus={handleAllocateSurplus}
            onCreateInvestment={handleCreateInvestment}
            onUpdateInvestment={handleUpdateInvestment}
            onDeleteInvestment={handleDeleteInvestment}
            onRecordSnapshot={handleRecordSnapshot}
            onForecastGrowth={handleForecastGrowth}
            onFetchSuggestions={handleFetchSuggestions}
          />
        )}

        {activeTab === "recovery" && (
          <RecoveryPanel
            currency={currency}
            isAuthenticated={Boolean(user)}
            streaks={streaks}
            triggers={triggers}
            triggerSummary={triggerSummary}
            windowDays={triggerWindowDays}
            onWindowDaysChange={handleTriggerWindowChange}
            onSubmitCheckin={handleDailyCheckin}
            onLogTrigger={handleLogTrigger}
            onUpdateTrigger={handleUpdateTrigger}
            onDeleteTrigger={handleDeleteTrigger}
          />
        )}

        {activeTab === "sponsor" && (
          <SponsorPanel
            currency={currency}
            user={user}
            links={sponsorLinks}
            selectedSummary={sponsorSummary}
            onCreateInvite={handleCreateSponsorInvite}
            onAcceptInvite={handleAcceptSponsorInvite}
            onUpdatePermissions={handleUpdateSponsorPermissions}
            onRevokeLink={handleRevokeSponsorLink}
            onLoadSummary={handleLoadSponseeSummary}
          />
        )}

        {activeTab === "notes" && (
          <NotepadPanel
            isAuthenticated={Boolean(user)}
            notepad={notepad}
            onSaveNotepad={handleSaveNotepad}
          />
        )}
      </main>
    </div>
  );
}
