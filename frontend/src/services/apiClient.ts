/**
 * Purpose: Typed HTTP service client for communicating with the Money Plan FastAPI backend.
 * Role: service
 * Patterns: service-layer, structured-errors
 * Tests: frontend/tests/apiClient.test.ts
 * Invariants: Uses injected fetch for testability; maps backend error payloads into structured ApiError.
 */

import type {
  AISettingsRead,
  AISettingsUpdate,
  AIWarmupRead,
  AbstinenceCheckinRead,
  AmortizationSchedule,
  BudgetCategoryCreate,
  BudgetCategoryRead,
  BudgetCategoryUpdate,
  CategoryDeleteResult,
  CreditScoreCreate,
  CreditScoreRead,
  CreditScoreUpdate,
  DebtCreate,
  DebtInterestCreate,
  DebtInterestRead,
  DebtPaymentCreate,
  DebtPaymentRead,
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
  InvestmentSnapshotRead,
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
  SavingsContributionRead,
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
  SuggestionListResponse,
  SurplusAllocationPlan,
  SurplusAllocationRequest,
  TargetDateSolution,
  TokenResponse,
  TransactionCreate,
  TransactionRead,
  TransactionUpdate,
  TriggerLogCreate,
  TriggerLogRead,
  TriggerLogUpdate,
  TriggerPatternSummary,
  UserPreferencesUpdate,
  UserRead,
  UserRole,
  WhatIfDeltaRequest,
  WhatIfDeltaResult,
} from "../types/api";

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function formatValidationDetail(detail: unknown): string | null {
  if (typeof detail === "string") {
    return detail;
  }
  if (Array.isArray(detail) && detail.length > 0) {
    const messages = detail
      .map((item) => {
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          const loc = Array.isArray(rec.loc) ? rec.loc.filter((x) => x !== "body").join(".") : "";
          const msg = typeof rec.msg === "string" ? rec.msg : "";
          return loc && msg ? `${loc}: ${msg}` : msg || loc;
        }
        return String(item);
      })
      .filter(Boolean);
    if (messages.length > 0) {
      return messages.join("; ");
    }
  }
  return null;
}

export class MoneyPlanApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private token: string | null = null;

  constructor(baseUrl?: string, fetchImpl?: FetchLike) {
    const fallback =
      typeof process !== "undefined" && process.env?.NEXT_PUBLIC_API_URL
        ? process.env.NEXT_PUBLIC_API_URL
        : "http://localhost:8000";
    this.baseUrl = (baseUrl ?? fallback).replace(/\/+$/, "");
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(init.headers as Record<string, string> | undefined),
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });
    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = { message: text };
      }
    }
    if (!response.ok) {
      const code =
        typeof parsed.code === "string"
          ? parsed.code
          : response.status === 422
            ? "VALIDATION_ERROR"
            : "HTTP_ERROR";
      const detailMessage = formatValidationDetail(parsed.detail);
      const message =
        typeof parsed.message === "string"
          ? parsed.message
          : detailMessage ?? `Request failed with status ${response.status}`;
      throw new ApiError(code, message, response.status);
    }
    return parsed as T;
  }

  // ---- Auth ----
  async register(payload: {
    email: string;
    display_name: string;
    password: string;
    role?: UserRole;
    timezone?: string;
    currency?: string;
  }): Promise<TokenResponse> {
    const res = await this.request<TokenResponse>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    this.setToken(res.access_token);
    return res;
  }

  async login(email: string, password: string): Promise<TokenResponse> {
    const res = await this.request<TokenResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    this.setToken(res.access_token);
    return res;
  }

  async getMe(): Promise<UserRead> {
    return this.request<UserRead>("/api/auth/me");
  }

  async updatePreferences(payload: UserPreferencesUpdate): Promise<UserRead> {
    return this.request<UserRead>("/api/auth/preferences", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  }

  // ---- Payment Accounts & Cards ----
  async listAccounts(includeInactive: boolean = false): Promise<PaymentAccountRead[]> {
    const q = includeInactive ? "?include_inactive=true" : "";
    return this.request<PaymentAccountRead[]>(`/api/accounts${q}`);
  }

  async createAccount(payload: PaymentAccountCreate): Promise<PaymentAccountRead> {
    return this.request<PaymentAccountRead>("/api/accounts", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async updateAccount(
    accountId: string,
    payload: PaymentAccountUpdate,
  ): Promise<PaymentAccountRead> {
    return this.request<PaymentAccountRead>(`/api/accounts/${encodeURIComponent(accountId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  }

  async deleteAccount(accountId: string): Promise<void> {
    await this.request<Record<string, never>>(`/api/accounts/${encodeURIComponent(accountId)}`, {
      method: "DELETE",
    });
  }

  // ---- Flexible Income ----
  async listIncomeSources(): Promise<IncomeSourceRead[]> {
    return this.request<IncomeSourceRead[]>("/api/income/sources");
  }

  async createIncomeSource(payload: IncomeSourceCreate): Promise<IncomeSourceRead> {
    return this.request<IncomeSourceRead>("/api/income/sources", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async updateIncomeSource(
    sourceId: string,
    payload: IncomeSourceUpdate,
  ): Promise<IncomeSourceRead> {
    return this.request<IncomeSourceRead>(`/api/income/sources/${encodeURIComponent(sourceId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  }

  async deleteIncomeSource(sourceId: string): Promise<void> {
    await this.request<Record<string, never>>(
      `/api/income/sources/${encodeURIComponent(sourceId)}`,
      { method: "DELETE" },
    );
  }

  async recordPaycheck(payload: PaycheckCreate): Promise<PaycheckRead> {
    return this.request<PaycheckRead>("/api/income/paychecks", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async listPaychecks(
    monthYear?: string,
    startDate?: string,
    endDate?: string,
  ): Promise<PaycheckRead[]> {
    const params = new URLSearchParams();
    if (monthYear) params.set("month_year", monthYear);
    if (startDate) params.set("start_date", startDate);
    if (endDate) params.set("end_date", endDate);
    const qs = params.toString();
    return this.request<PaycheckRead[]>(`/api/income/paychecks${qs ? `?${qs}` : ""}`);
  }

  async updatePaycheck(paycheckId: string, payload: PaycheckUpdate): Promise<PaycheckRead> {
    return this.request<PaycheckRead>(`/api/income/paychecks/${encodeURIComponent(paycheckId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  }

  async deletePaycheck(paycheckId: string): Promise<void> {
    await this.request<Record<string, never>>(
      `/api/income/paychecks/${encodeURIComponent(paycheckId)}`,
      { method: "DELETE" },
    );
  }

  async recordGigJob(payload: GigJobCreate): Promise<GigJobRead> {
    return this.request<GigJobRead>("/api/income/gig-jobs", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async listGigJobs(
    monthYear?: string,
    startDate?: string,
    endDate?: string,
  ): Promise<GigJobRead[]> {
    const params = new URLSearchParams();
    if (monthYear) params.set("month_year", monthYear);
    if (startDate) params.set("start_date", startDate);
    if (endDate) params.set("end_date", endDate);
    const qs = params.toString();
    return this.request<GigJobRead[]>(`/api/income/gig-jobs${qs ? `?${qs}` : ""}`);
  }

  async updateGigJob(jobId: string, payload: GigJobUpdate): Promise<GigJobRead> {
    return this.request<GigJobRead>(`/api/income/gig-jobs/${encodeURIComponent(jobId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  }

  async deleteGigJob(jobId: string): Promise<void> {
    await this.request<Record<string, never>>(
      `/api/income/gig-jobs/${encodeURIComponent(jobId)}`,
      { method: "DELETE" },
    );
  }

  async forecastShortfall(payload: ShortfallForecastRequest): Promise<ShortfallForecastResponse> {
    return this.request<ShortfallForecastResponse>("/api/income/shortfall-forecast", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async getMonthlyCashFlow(monthYear: string): Promise<MonthlyCashFlowSummary> {
    return this.request<MonthlyCashFlowSummary>(
      `/api/income/cash-flow?month_year=${encodeURIComponent(monthYear)}`,
    );
  }

  // ---- Spending Plan & Receipts ----
  async upsertSpendingPlan(
    monthYearOrPayload: string | SpendingPlanUpsert,
    incomeOverride?: string | null,
  ): Promise<SpendingPlanRead> {
    const body: SpendingPlanUpsert =
      typeof monthYearOrPayload === "string"
        ? {
            month_year: monthYearOrPayload,
            income_override_amount: incomeOverride ?? null,
            seed_presets: true,
          }
        : { seed_presets: true, ...monthYearOrPayload };
    return this.request<SpendingPlanRead>("/api/spending-plan/plans", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async getSpendingPlan(monthYear: string): Promise<SpendingPlanRead> {
    return this.request<SpendingPlanRead>(
      `/api/spending-plan/plans/${encodeURIComponent(monthYear)}`,
    );
  }

  async createCategory(payload: BudgetCategoryCreate): Promise<BudgetCategoryRead> {
    return this.request<BudgetCategoryRead>("/api/spending-plan/categories", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async updateCategory(
    categoryId: string,
    payload: BudgetCategoryUpdate,
  ): Promise<BudgetCategoryRead> {
    return this.request<BudgetCategoryRead>(
      `/api/spending-plan/categories/${encodeURIComponent(categoryId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  }

  async deleteCategory(categoryId: string): Promise<CategoryDeleteResult> {
    return this.request<CategoryDeleteResult>(
      `/api/spending-plan/categories/${encodeURIComponent(categoryId)}`,
      { method: "DELETE" },
    );
  }

  async createTransaction(payload: TransactionCreate): Promise<TransactionRead> {
    return this.request<TransactionRead>("/api/spending-plan/transactions", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async listTransactions(startDate?: string, endDate?: string): Promise<TransactionRead[]> {
    const params = new URLSearchParams();
    if (startDate) params.set("start_date", startDate);
    if (endDate) params.set("end_date", endDate);
    const qs = params.toString();
    return this.request<TransactionRead[]>(`/api/spending-plan/transactions${qs ? `?${qs}` : ""}`);
  }

  async findDuplicateTransactions(
    date: string,
    amount: string,
    merchant: string,
  ): Promise<TransactionRead[]> {
    const params = new URLSearchParams({
      date,
      amount,
      merchant,
    });
    return this.request<TransactionRead[]>(
      `/api/spending-plan/transactions/duplicates?${params.toString()}`,
    );
  }

  async updateTransaction(
    transactionId: string,
    payload: TransactionUpdate,
  ): Promise<TransactionRead> {
    return this.request<TransactionRead>(
      `/api/spending-plan/transactions/${encodeURIComponent(transactionId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  }

  async deleteTransaction(transactionId: string): Promise<void> {
    await this.request<Record<string, never>>(
      `/api/spending-plan/transactions/${encodeURIComponent(transactionId)}`,
      { method: "DELETE" },
    );
  }

  async extractReceipt(
    fileName: string,
    planId?: string,
    contentBase64: string = "",
    clientDate?: string,
  ): Promise<ReceiptRead> {
    const now = new Date();
    const localToday =
      clientDate ??
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    return this.request<ReceiptRead>("/api/spending-plan/receipts/extract", {
      method: "POST",
      body: JSON.stringify({
        file_name: fileName,
        content_base64: contentBase64,
        plan_id: planId ?? null,
        client_date: localToday,
      }),
    });
  }

  async confirmReceipt(
    receiptId: string,
    payload: ReceiptConfirmRequest,
  ): Promise<TransactionRead> {
    return this.request<TransactionRead>(
      `/api/spending-plan/receipts/${encodeURIComponent(receiptId)}/confirm`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  }

  // ---- Pressure Relief & Debt Amortization ----
  async createDebt(payload: DebtCreate): Promise<DebtRead> {
    return this.request<DebtRead>("/api/pressure-relief/debts", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async listDebts(includeClosed: boolean = false): Promise<DebtRead[]> {
    const q = includeClosed ? "?include_closed=true" : "";
    return this.request<DebtRead[]>(`/api/pressure-relief/debts${q}`);
  }

  async listDebtTransactions(
    debtId?: string,
    startDate?: string,
    endDate?: string,
  ): Promise<TransactionRead[]> {
    const params = new URLSearchParams();
    if (debtId) params.set("debt_id", debtId);
    if (startDate) params.set("start_date", startDate);
    if (endDate) params.set("end_date", endDate);
    const qs = params.toString();
    return this.request<TransactionRead[]>(
      `/api/pressure-relief/debts/transactions${qs ? `?${qs}` : ""}`,
    );
  }

  async updateDebt(debtId: string, payload: DebtUpdate): Promise<DebtRead> {
    return this.request<DebtRead>(`/api/pressure-relief/debts/${encodeURIComponent(debtId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  }

  async deleteDebt(debtId: string): Promise<void> {
    await this.request<Record<string, never>>(
      `/api/pressure-relief/debts/${encodeURIComponent(debtId)}`,
      { method: "DELETE" },
    );
  }

  async recordDebtPayment(debtId: string, payload: DebtPaymentCreate): Promise<DebtPaymentRead> {
    return this.request<DebtPaymentRead>(
      `/api/pressure-relief/debts/${encodeURIComponent(debtId)}/payments`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  }

  async addDebtInterest(debtId: string, payload: DebtInterestCreate): Promise<DebtInterestRead> {
    return this.request<DebtInterestRead>(
      `/api/pressure-relief/debts/${encodeURIComponent(debtId)}/interest`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  }

  async getSolvency(monthYear: string): Promise<SolvencySummary> {
    return this.request<SolvencySummary>(
      `/api/pressure-relief/solvency?month_year=${encodeURIComponent(monthYear)}`,
    );
  }

  async simulateAmortization(
    strategy: RolloverStrategy = "avalanche",
    monthlyBudget?: string | null,
    debtId?: string | null,
  ): Promise<AmortizationSchedule> {
    const params = new URLSearchParams({ strategy });
    if (monthlyBudget) params.set("monthly_budget", monthlyBudget);
    if (debtId) params.set("debt_id", debtId);
    return this.request<AmortizationSchedule>(
      `/api/pressure-relief/amortization?${params.toString()}`,
    );
  }

  async solveTargetDate(
    targetDate: string,
    strategy: RolloverStrategy = "avalanche",
    monthYear?: string,
    debtId?: string | null,
  ): Promise<TargetDateSolution> {
    return this.request<TargetDateSolution>("/api/pressure-relief/target-date", {
      method: "POST",
      body: JSON.stringify({
        target_date: targetDate,
        strategy,
        month_year: monthYear ?? null,
        debt_id: debtId ?? null,
      }),
    });
  }

  async simulateWhatIf(payload: WhatIfDeltaRequest): Promise<WhatIfDeltaResult> {
    return this.request<WhatIfDeltaResult>("/api/pressure-relief/what-if", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async exportPrg(monthYear: string): Promise<PrgExportResponse> {
    return this.request<PrgExportResponse>(
      `/api/pressure-relief/prg-export?month_year=${encodeURIComponent(monthYear)}`,
    );
  }

  // ---- Savings Goals, Surplus Allocation & Investments ----
  async createSavingsGoal(payload: SavingsGoalCreate): Promise<SavingsGoalRead> {
    return this.request<SavingsGoalRead>("/api/wealth/savings-goals", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async listSavingsGoals(): Promise<SavingsGoalRead[]> {
    return this.request<SavingsGoalRead[]>("/api/wealth/savings-goals");
  }

  async updateSavingsGoal(goalId: string, payload: SavingsGoalUpdate): Promise<SavingsGoalRead> {
    return this.request<SavingsGoalRead>(
      `/api/wealth/savings-goals/${encodeURIComponent(goalId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  }

  async deleteSavingsGoal(goalId: string): Promise<void> {
    await this.request<Record<string, never>>(
      `/api/wealth/savings-goals/${encodeURIComponent(goalId)}`,
      { method: "DELETE" },
    );
  }

  async recordSavingsContribution(
    goalId: string,
    payload: SavingsContributionCreate,
  ): Promise<SavingsContributionRead> {
    return this.request<SavingsContributionRead>(
      `/api/wealth/savings-goals/${encodeURIComponent(goalId)}/contributions`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  }

  async allocateSurplus(payload: SurplusAllocationRequest): Promise<SurplusAllocationPlan> {
    return this.request<SurplusAllocationPlan>("/api/wealth/surplus-allocation", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async createInvestment(payload: InvestmentHoldingCreate): Promise<InvestmentHoldingRead> {
    return this.request<InvestmentHoldingRead>("/api/wealth/investments", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async listInvestments(): Promise<InvestmentHoldingRead[]> {
    return this.request<InvestmentHoldingRead[]>("/api/wealth/investments");
  }

  async updateInvestment(
    holdingId: string,
    payload: InvestmentHoldingUpdate,
  ): Promise<InvestmentHoldingRead> {
    return this.request<InvestmentHoldingRead>(
      `/api/wealth/investments/${encodeURIComponent(holdingId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  }

  async deleteInvestment(holdingId: string): Promise<void> {
    await this.request<Record<string, never>>(
      `/api/wealth/investments/${encodeURIComponent(holdingId)}`,
      { method: "DELETE" },
    );
  }

  async recordInvestmentSnapshot(
    holdingId: string,
    payload: InvestmentSnapshotCreate,
  ): Promise<InvestmentSnapshotRead> {
    return this.request<InvestmentSnapshotRead>(
      `/api/wealth/investments/${encodeURIComponent(holdingId)}/snapshots`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  }

  async forecastInvestments(years: number = 10): Promise<GrowthProjection> {
    return this.request<GrowthProjection>(`/api/wealth/investments/forecast?years=${years}`);
  }

  async getNetWorth(): Promise<NetWorthSnapshot> {
    return this.request<NetWorthSnapshot>("/api/wealth/net-worth");
  }

  // ---- Recovery Suite ----
  async logTrigger(payload: TriggerLogCreate): Promise<TriggerLogRead> {
    return this.request<TriggerLogRead>("/api/recovery/triggers", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async listTriggers(windowDays: number = 30): Promise<TriggerLogRead[]> {
    return this.request<TriggerLogRead[]>(`/api/recovery/triggers?window_days=${windowDays}`);
  }

  async updateTrigger(triggerId: string, payload: TriggerLogUpdate): Promise<TriggerLogRead> {
    return this.request<TriggerLogRead>(
      `/api/recovery/triggers/${encodeURIComponent(triggerId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  }

  async deleteTrigger(triggerId: string): Promise<void> {
    await this.request<Record<string, never>>(
      `/api/recovery/triggers/${encodeURIComponent(triggerId)}`,
      { method: "DELETE" },
    );
  }

  async getTriggerSummary(windowDays: number = 30): Promise<TriggerPatternSummary> {
    return this.request<TriggerPatternSummary>(
      `/api/recovery/triggers/summary?window_days=${windowDays}`,
    );
  }

  async submitCheckin(
    isAbstinent: boolean,
    reflectionNote: string = "",
    checkinDate?: string,
  ): Promise<AbstinenceCheckinRead> {
    return this.request<AbstinenceCheckinRead>("/api/recovery/checkins", {
      method: "POST",
      body: JSON.stringify({
        is_abstinent: isAbstinent,
        reflection_note: reflectionNote,
        checkin_date: checkinDate ?? null,
      }),
    });
  }

  async getStreaks(monthYear?: string): Promise<StreakSummary> {
    const query = monthYear ? `?month_year=${encodeURIComponent(monthYear)}` : "";
    return this.request<StreakSummary>(`/api/recovery/streaks${query}`);
  }

  // ---- Sponsor / Sponsee Sharing ----
  async createSponsorInvite(payload: SponsorInviteCreate): Promise<SponsorLinkRead> {
    return this.request<SponsorLinkRead>("/api/sponsor/invites", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async acceptSponsorInvite(inviteToken: string): Promise<SponsorLinkRead> {
    return this.request<SponsorLinkRead>("/api/sponsor/invites/accept", {
      method: "POST",
      body: JSON.stringify({ invite_token: inviteToken }),
    });
  }

  async listSponsorLinks(): Promise<SponsorLinkRead[]> {
    return this.request<SponsorLinkRead[]>("/api/sponsor/links");
  }

  async updateSponsorPermissions(
    linkId: string,
    payload: SponsorPermissionsUpdate,
  ): Promise<SponsorLinkRead> {
    return this.request<SponsorLinkRead>(
      `/api/sponsor/links/${encodeURIComponent(linkId)}/permissions`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  }

  async revokeSponsorLink(linkId: string): Promise<SponsorLinkRead> {
    return this.request<SponsorLinkRead>(
      `/api/sponsor/links/${encodeURIComponent(linkId)}/revoke`,
      { method: "POST" },
    );
  }

  async getSponseeSummary(sponseeId: string, monthYear: string): Promise<SponsorViewSummary> {
    return this.request<SponsorViewSummary>(
      `/api/sponsor/sponsees/${encodeURIComponent(sponseeId)}/summary?month_year=${encodeURIComponent(monthYear)}`,
    );
  }

  // ---- Personal Notepad ----
  async getNotepad(): Promise<NotepadRead> {
    return this.request<NotepadRead>("/api/notepad");
  }

  async saveNotepad(content: string): Promise<NotepadRead> {
    return this.request<NotepadRead>("/api/notepad", {
      method: "PUT",
      body: JSON.stringify({ content }),
    });
  }

  // ---- Credit Score Tracking ----
  async listCreditScores(): Promise<CreditScoreRead[]> {
    return this.request<CreditScoreRead[]>("/api/credit-scores");
  }

  async createCreditScore(payload: CreditScoreCreate): Promise<CreditScoreRead> {
    return this.request<CreditScoreRead>("/api/credit-scores", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async updateCreditScore(
    entryId: string,
    payload: CreditScoreUpdate,
  ): Promise<CreditScoreRead> {
    return this.request<CreditScoreRead>(`/api/credit-scores/${encodeURIComponent(entryId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  }

  async deleteCreditScore(entryId: string): Promise<void> {
    await this.request<Record<string, never>>(
      `/api/credit-scores/${encodeURIComponent(entryId)}`,
      { method: "DELETE" },
    );
  }

  // ---- Recurring Payment Calendar ----
  async listRecurringPayments(includeInactive: boolean = true): Promise<RecurringPaymentRead[]> {
    const q = includeInactive ? "?include_inactive=true" : "?include_inactive=false";
    return this.request<RecurringPaymentRead[]>(`/api/recurring-payments${q}`);
  }

  async createRecurringPayment(payload: RecurringPaymentCreate): Promise<RecurringPaymentRead> {
    return this.request<RecurringPaymentRead>("/api/recurring-payments", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async updateRecurringPayment(
    paymentId: string,
    payload: RecurringPaymentUpdate,
  ): Promise<RecurringPaymentRead> {
    return this.request<RecurringPaymentRead>(
      `/api/recurring-payments/${encodeURIComponent(paymentId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  }

  async deleteRecurringPayment(paymentId: string): Promise<void> {
    await this.request<Record<string, never>>(
      `/api/recurring-payments/${encodeURIComponent(paymentId)}`,
      { method: "DELETE" },
    );
  }

  async logRecurringPaymentPaid(
    paymentId: string,
    payload: RecurringPaymentLogRequest,
  ): Promise<TransactionRead> {
    return this.request<TransactionRead>(
      `/api/recurring-payments/${encodeURIComponent(paymentId)}/log-paid`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  }

  // ---- AJAX Autocomplete Suggestions ----
  async getSuggestions(
    field: SuggestionField,
    query: string = "",
    limit: number = 10,
  ): Promise<SuggestionListResponse> {
    const params = new URLSearchParams({
      field,
      q: query,
      limit: String(limit),
    });
    return this.request<SuggestionListResponse>(`/api/suggestions?${params.toString()}`);
  }

  async listMerchants(): Promise<MerchantSummaryItem[]> {
    return this.request<MerchantSummaryItem[]>("/api/suggestions/merchants");
  }

  async mergeMerchants(payload: MerchantMergeRequest): Promise<MerchantMergeResult> {
    return this.request<MerchantMergeResult>("/api/suggestions/merchants/merge", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  // ---- Per-User AI Settings ----
  async getAISettings(): Promise<AISettingsRead> {
    return this.request<AISettingsRead>("/api/settings/ai");
  }

  async updateAISettings(payload: AISettingsUpdate): Promise<AISettingsRead> {
    return this.request<AISettingsRead>("/api/settings/ai", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  }

  async warmupAIModel(): Promise<AIWarmupRead> {
    return this.request<AIWarmupRead>("/api/settings/ai/warmup", {
      method: "POST",
    });
  }

  // ---- Reports & Multi-Month Analytics ----
  async getMonthlySeries(
    startMonth: string,
    endMonth: string,
    anchorMonth?: string,
  ): Promise<MonthlySeriesResponse> {
    const params = new URLSearchParams({
      start_month: startMonth,
      end_month: endMonth,
    });
    if (anchorMonth) params.set("anchor_month", anchorMonth);
    return this.request<MonthlySeriesResponse>(`/api/reports/monthly-series?${params.toString()}`);
  }

  async generatePdfReport(payload: PdfReportRequest): Promise<Uint8Array> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    const response = await this.fetchImpl(`${this.baseUrl}/api/reports/pdf`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      let message = `PDF generation failed with status ${response.status}`;
      try {
        const parsed = (await response.json()) as Record<string, unknown>;
        if (typeof parsed.message === "string") message = parsed.message;
      } catch {
        // Ignore non-JSON error body
      }
      throw new ApiError("PDF_EXPORT_ERROR", message, response.status);
    }
    const buf = await response.arrayBuffer();
    return new Uint8Array(buf);
  }
}
