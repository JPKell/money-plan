/**
 * Purpose: Define strict TypeScript interfaces mirroring the FastAPI Pydantic v2 domain contracts.
 * Role: schema
 * Patterns: none
 * Tests: frontend/tests/apiClient.test.ts
 * Invariants: Monetary fields remain decimal strings to prevent IEEE-754 floating-point drift.
 */

export type UserRole = "member" | "sponsee" | "sponsor";
export type PayStructure =
  | "fixed_monthly"
  | "biweekly_variable"
  | "weekly_variable"
  | "hourly_variable"
  | "gig_bit_work";
export type ProjectionMode =
  | "rolling_average"
  | "conservative_two_paycheck"
  | "hourly_extrapolation"
  | "monthly_actuals";
export type CategoryType = "fixed_essential" | "variable" | "debt_payment" | "savings";
export type DebtType =
  | "credit_card"
  | "line_of_credit"
  | "personal_loan"
  | "medical"
  | "tax"
  | "other";
export type DebtStatus = "active" | "paid_off" | "closed";
export type RolloverStrategy = "avalanche" | "snowball" | "custom";
export type GoalType = "prudent_reserve" | "sinking_fund" | "custom";
export type GoalStatus = "active" | "completed" | "paused";
export type AssetClass =
  | "mutual_fund"
  | "stock"
  | "etf"
  | "bond"
  | "gic_cd"
  | "retirement_account"
  | "other";
export type CompoundingFrequency = "monthly" | "quarterly" | "annually";
export type SponsorLinkStatus = "pending" | "active" | "revoked";
export type AccountType =
  | "checking"
  | "savings"
  | "debit_card"
  | "credit_card"
  | "line_of_credit"
  | "prepaid_credit_card"
  | "cash"
  | "e_transfer"
  | "prepaid"
  | "other";
export type TransactionKind = "expense" | "debt_payment" | "debt_interest";
export type PaymentMethod =
  | "debit"
  | "cash"
  | "credit_card"
  | "prepaid_credit_card"
  | "e_transfer"
  | "bank_transfer"
  | "cheque"
  | "prepaid"
  | "other";

export interface PaymentAccountCreate {
  name: string;
  account_type?: AccountType;
  institution?: string;
  last_four?: string;
  current_balance?: string;
  credit_limit?: string | null;
  currency?: string;
  notes?: string;
}

export interface PaymentAccountUpdate {
  name?: string | null;
  account_type?: AccountType | null;
  institution?: string | null;
  last_four?: string | null;
  current_balance?: string | null;
  credit_limit?: string | null;
  currency?: string | null;
  is_active?: boolean | null;
  notes?: string | null;
}

export interface PaymentAccountRead {
  id: string;
  user_id: string;
  name: string;
  account_type: AccountType;
  institution: string;
  last_four: string;
  current_balance: string;
  credit_limit: string | null;
  currency: string;
  is_active: boolean;
  notes: string;
  linked_debt_id?: string | null;
  created_at?: string;
}

export interface UserRead {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  currency: string;
  timezone: string;
  theme?: string;
  color_mode?: string;
  created_at: string;
}

export interface UserPreferencesUpdate {
  theme?: string;
  color_mode?: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  user: UserRead;
}

export interface IncomeSourceCreate {
  name: string;
  pay_structure: PayStructure;
  fixed_monthly_amount?: string | null;
  target_weekly_hours?: string | null;
  lookback_days?: number;
  projection_mode?: ProjectionMode;
  payment_account_id?: string | null;
  is_active?: boolean;
}

export interface IncomeSourceUpdate {
  name?: string | null;
  pay_structure?: PayStructure | null;
  fixed_monthly_amount?: string | null;
  target_weekly_hours?: string | null;
  lookback_days?: number | null;
  projection_mode?: ProjectionMode | null;
  payment_account_id?: string | null;
  is_active?: boolean | null;
}

export interface IncomeSourceRead {
  id: string;
  user_id: string;
  name: string;
  pay_structure: PayStructure;
  fixed_monthly_amount: string | null;
  target_weekly_hours: string | null;
  lookback_days: number;
  projection_mode: ProjectionMode;
  payment_account_id?: string | null;
  is_active: boolean;
  created_at: string;
}

export interface PaycheckCreate {
  income_source_id?: string | null;
  payment_account_id?: string | null;
  pay_date?: string | null;
  net_amount: string;
  gross_amount?: string | null;
  hours_worked?: string | null;
}

export interface PaycheckUpdate {
  income_source_id?: string | null;
  payment_account_id?: string | null;
  pay_date?: string | null;
  net_amount?: string | null;
  gross_amount?: string | null;
  hours_worked?: string | null;
}

export interface PaycheckRead {
  id: string;
  user_id: string;
  income_source_id: string;
  payment_account_id?: string | null;
  pay_date: string;
  net_amount: string;
  gross_amount: string | null;
  hours_worked: string | null;
}

export interface GigJobCreate {
  income_source_id?: string | null;
  payment_account_id?: string | null;
  job_date?: string | null;
  label?: string;
  hourly_rate?: string | null;
  hours_worked?: string | null;
  net_amount: string;
  currency?: string;
  fx_rate_to_base?: string;
}

export interface GigJobUpdate {
  income_source_id?: string | null;
  payment_account_id?: string | null;
  job_date?: string | null;
  label?: string | null;
  hourly_rate?: string | null;
  hours_worked?: string | null;
  net_amount?: string | null;
  currency?: string | null;
  fx_rate_to_base?: string | null;
}

export interface GigJobRead {
  id: string;
  user_id: string;
  income_source_id: string;
  payment_account_id?: string | null;
  job_date: string;
  label: string;
  hourly_rate: string | null;
  hours_worked: string | null;
  net_amount: string;
  currency: string;
  base_currency_amount: string;
}

export interface ShortfallForecastRequest {
  income_source_id: string;
  scheduled_weekly_hours: string;
  weekly_expense_baseline: string;
}

export interface IncomeStreamSummary {
  source_id: string;
  name: string;
  pay_structure: PayStructure;
  projection_mode: ProjectionMode;
  normalized_monthly_net: string;
  average_net_paycheck: string | null;
  rolling_average_monthly?: string;
  rolling_average_per_deposit?: string | null;
  last_pay_date?: string | null;
  effective_hourly_rate: string | null;
  actual_month_total: string;
}

export interface MonthlyCashFlowSummary {
  month_year: string;
  normalized_monthly_net_income: string;
  actual_monthly_income: string;
  total_monthly_expenses: string;
  net_monthly_cash_flow: string;
  effective_hourly_take_home_rate: string | null;
  streams: IncomeStreamSummary[];
}

export interface ShortfallForecastResponse {
  effective_hourly_take_home_rate: string;
  projected_weekly_pay: string;
  projected_monthly_pay: string;
  weekly_expense_baseline: string;
  weekly_surplus_or_shortfall: string;
  has_shortfall: boolean;
}

export interface SpendingPlanUpsert {
  month_year: string;
  income_override_amount?: string | null;
  daily_limit?: string | null;
  weekly_limit?: string | null;
  seed_presets?: boolean;
}

export interface BudgetCategoryCreate {
  plan_id: string;
  parent_category_id?: string | null;
  name: string;
  type: CategoryType;
  planned_amount: string;
  sort_order?: number;
}

export interface BudgetCategoryUpdate {
  name?: string | null;
  type?: CategoryType | null;
  parent_category_id?: string | null;
  planned_amount?: string | null;
  sort_order?: number | null;
  is_archived?: boolean | null;
}

export interface BudgetCategoryRead {
  id: string;
  plan_id: string;
  user_id: string;
  parent_category_id: string | null;
  name: string;
  type: CategoryType;
  planned_amount: string;
  sort_order: number;
  is_system_template: boolean;
  is_archived: boolean;
}

export interface CategoryDeleteResult {
  category_id: string;
  action: "deleted" | "archived";
}

export interface SpendingPlanRead {
  id: string;
  user_id: string;
  month_year: string;
  computed_monthly_net_income: string;
  income_override_amount: string | null;
  effective_monthly_income: string;
  daily_limit: string | null;
  weekly_limit: string | null;
  fixed_essentials_total: string;
  variable_total: string;
  debt_payment_total: string;
  savings_total: string;
  total_planned_allocations: string;
  unallocated_surplus: string;
  categories: BudgetCategoryRead[];
  archived_categories?: BudgetCategoryRead[];
}

export interface TransactionCreate {
  category_id?: string | null;
  payment_account_id?: string | null;
  debt_id?: string | null;
  receipt_id?: string | null;
  date: string;
  amount: string;
  merchant?: string;
  payment_method?: PaymentMethod;
  is_unsecured_debt?: boolean;
  notes?: string;
}

export interface TransactionUpdate {
  category_id?: string | null;
  payment_account_id?: string | null;
  date?: string | null;
  amount?: string | null;
  merchant?: string | null;
  payment_method?: PaymentMethod | null;
  is_unsecured_debt?: boolean | null;
  notes?: string | null;
}

export interface TransactionRead {
  id: string;
  user_id: string;
  category_id: string | null;
  category_name?: string | null;
  payment_account_id?: string | null;
  debt_id?: string | null;
  receipt_id: string | null;
  date: string;
  amount: string;
  merchant: string;
  payment_method?: PaymentMethod | string;
  transaction_kind?: TransactionKind;
  is_unsecured_debt: boolean;
  notes: string;
}

export interface ReceiptLineItem {
  description: string;
  amount: string;
}

export interface ReceiptExtraction {
  merchant: string;
  date: string;
  total_amount: string;
  currency: string;
  line_items: ReceiptLineItem[];
  suggested_category: string;
  confidence_score: string;
}

export interface ReceiptRead {
  id: string;
  user_id: string;
  file_path: string;
  raw_ocr_json: Record<string, unknown>;
  extraction_status: string;
  confirmed_at: string | null;
}

export interface ReceiptConfirmRequest {
  category_id?: string | null;
  payment_account_id?: string | null;
  date: string;
  amount: string;
  merchant: string;
  payment_method?: PaymentMethod;
  is_unsecured_debt?: boolean;
  notes?: string;
}

export interface DebtCreate {
  creditor_name: string;
  debt_type?: DebtType;
  balance: string;
  apr?: string;
  min_payment?: string;
  planned_payment?: string;
  target_payoff_date?: string | null;
  payment_account_id?: string | null;
}

export interface DebtUpdate {
  creditor_name?: string | null;
  debt_type?: DebtType | null;
  balance?: string | null;
  apr?: string | null;
  min_payment?: string | null;
  planned_payment?: string | null;
  target_payoff_date?: string | null;
  status?: DebtStatus | null;
  payment_account_id?: string | null;
}

export interface DebtPaymentCreate {
  amount: string;
  payment_date?: string | null;
  payment_method?: PaymentMethod;
  payment_account_id?: string | null;
  notes?: string;
}

export interface DebtPaymentRead {
  debt: DebtRead;
  transaction_id: string;
  amount_paid: string;
  payment_date: string;
  previous_balance: string;
  new_balance: string;
}

export interface DebtInterestCreate {
  amount?: string | null;
  charge_date?: string | null;
  notes?: string;
}

export interface DebtInterestRead {
  debt: DebtRead;
  transaction_id: string;
  interest_added: string;
  charge_date: string;
  previous_balance: string;
  new_balance: string;
}

export interface DebtRead {
  id: string;
  user_id: string;
  payment_account_id?: string | null;
  creditor_name: string;
  debt_type: DebtType;
  balance: string;
  apr: string;
  min_payment: string;
  planned_payment: string;
  target_payoff_date: string | null;
  status: DebtStatus;
  created_at?: string;
}

export interface SolvencySummary {
  month_year: string;
  monthly_net_income: string;
  fixed_essentials: string;
  total_debt_balance: string;
  total_min_debt_payments: string;
  total_planned_debt_payments: string;
  net_monthly_margin: string;
  debt_to_income_ratio: string;
}

export interface AmortizationStep {
  month_index: number;
  payment_date: string;
  payment_applied: string;
  interest_accrued: string;
  principal_paid: string;
  remaining_balance: string;
}

export interface DebtPayoffMilestone {
  debt_id: string;
  creditor_name: string;
  months_to_payoff: number;
  payoff_date: string;
  total_interest: string;
}

export interface AmortizationSchedule {
  strategy: RolloverStrategy;
  monthly_budget: string;
  months_to_payoff: number;
  debt_free_date: string;
  total_interest: string;
  total_paid: string;
  first_month_interest: string;
  debt_milestones?: DebtPayoffMilestone[];
  schedule?: AmortizationStep[];
}

export interface TargetDateSolution {
  target_date: string;
  target_months: number;
  required_monthly_payment: string;
  minimum_payment_floor: string;
  projected_total_interest: string;
  solvency_margin: string | null;
  is_feasible: boolean | null;
  shortfall_to_goal: string | null;
}

export interface WhatIfDeltaRequest {
  debt_id?: string | null;
  strategy?: RolloverStrategy;
  delta_monthly_payment?: string;
  delta_new_charge?: string;
  target_charge_debt_id?: string | null;
}

export interface WhatIfDeltaResult {
  baseline_months: number;
  adjusted_months: number;
  months_delta: number;
  baseline_total_interest: string;
  adjusted_total_interest: string;
  lifetime_interest_delta: string;
  first_month_interest_delta: string;
  baseline_debt_free_date: string;
  adjusted_debt_free_date: string;
}

export interface PrgExportResponse {
  month_year: string;
  markdown: string;
  solvency: SolvencySummary;
}

export interface SavingsGoalCreate {
  name: string;
  goal_type?: GoalType;
  target_amount: string;
  current_amount?: string;
  target_date?: string | null;
  priority_order?: number;
  linked_category_id?: string | null;
}

export interface SavingsGoalUpdate {
  name?: string | null;
  goal_type?: GoalType | null;
  target_amount?: string | null;
  current_amount?: string | null;
  target_date?: string | null;
  priority_order?: number | null;
  status?: GoalStatus | null;
}

export interface SavingsContributionCreate {
  amount: string;
  contributed_at: string;
  transaction_id?: string | null;
  notes?: string;
}

export interface SavingsContributionRead {
  id: string;
  user_id: string;
  goal_id: string;
  transaction_id: string | null;
  contributed_at: string;
  amount: string;
  notes: string;
}

export interface SavingsGoalRead {
  id: string;
  user_id?: string;
  linked_category_id?: string | null;
  name: string;
  goal_type: GoalType;
  target_amount: string;
  current_amount: string;
  target_date?: string | null;
  priority_order?: number;
  status?: GoalStatus;
  percent_funded: string;
  remaining_amount: string;
  required_monthly_savings: string | null;
  created_at?: string;
}

export interface SurplusAllocationRequest {
  month_year: string;
  savings_pct: string;
  investment_pct: string;
  extra_debt_pct: string;
}

export interface SurplusAllocationPlan {
  month_year: string;
  available_surplus: string;
  to_savings_goals: string;
  to_investments: string;
  to_extra_debt_payment: string;
  unassigned_remainder: string;
  goal_allocations: Array<Record<string, string>>;
}

export interface InvestmentHoldingCreate {
  account_name: string;
  asset_class: AssetClass;
  ticker_or_label: string;
  current_value: string;
  expected_annual_return_pct: string;
  monthly_contribution?: string;
  currency?: string;
  compounding_frequency?: CompoundingFrequency;
  linked_category_id?: string | null;
}

export interface InvestmentHoldingUpdate {
  account_name?: string | null;
  asset_class?: AssetClass | null;
  ticker_or_label?: string | null;
  current_value?: string | null;
  expected_annual_return_pct?: string | null;
  monthly_contribution?: string | null;
  currency?: string | null;
  compounding_frequency?: CompoundingFrequency | null;
}

export interface InvestmentHoldingRead {
  id: string;
  user_id: string;
  linked_category_id: string | null;
  account_name: string;
  asset_class: AssetClass;
  ticker_or_label: string;
  current_value: string;
  expected_annual_return_pct: string;
  monthly_contribution: string;
  currency: string;
  compounding_frequency: CompoundingFrequency;
  created_at: string;
}

export interface InvestmentSnapshotCreate {
  recorded_at: string;
  value: string;
  contribution_amount?: string;
}

export interface InvestmentSnapshotRead {
  id: string;
  user_id: string;
  holding_id: string;
  recorded_at: string;
  value: string;
  contribution_amount: string;
}

export interface GrowthPoint {
  year: number;
  total_value: string;
  total_principal_contributed: string;
  compounded_returns: string;
}

export interface AssetAllocationSlice {
  asset_class: AssetClass;
  current_value: string;
  allocation_pct: string;
}

export interface GrowthProjection {
  years: number;
  starting_value: string;
  total_monthly_contribution: string;
  ending_value: string;
  total_principal_contributed: string;
  total_compounded_returns: string;
  timeline: GrowthPoint[];
  allocation_by_asset_class?: AssetAllocationSlice[];
}

export interface NetWorthSnapshot {
  total_savings: string;
  total_investments: string;
  total_assets: string;
  total_unsecured_debt: string;
  net_worth: string;
}

export interface TriggerLogCreate {
  occurred_at?: string | null;
  urge_intensity: number;
  emotions: string[];
  situation?: string;
  spent_money?: boolean;
  amount?: string | null;
  alternative_action?: string;
}

export interface TriggerLogUpdate {
  urge_intensity?: number | null;
  emotions?: string[] | null;
  situation?: string | null;
  spent_money?: boolean | null;
  amount?: string | null;
  alternative_action?: string | null;
}

export interface TriggerLogRead {
  id: string;
  user_id: string;
  occurred_at: string;
  urge_intensity: number;
  emotions: string[];
  situation: string;
  spent_money: boolean;
  amount: string | null;
  alternative_action: string;
}

export interface AbstinenceCheckinRead {
  id: string;
  user_id: string;
  checkin_date: string;
  is_abstinent: boolean;
  reflection_note: string;
}

export interface StreakSummary {
  timezone: string;
  today_local: string;
  current_streak_days: number;
  longest_streak_days: number;
  checked_in_today: boolean;
  month_summary: {
    month_year: string;
    abstinent_days: number;
    lapse_days: number;
    checked_in_days: number;
    days_in_month: number;
  };
}

export interface TriggerPatternSummary {
  window_days: number;
  total_triggers: number;
  spent_count: number;
  urge_to_spend_conversion_rate: string;
  average_urge_intensity: string;
  top_emotions: Array<{ emotion: string; count: number }>;
}

export interface SponsorInviteCreate {
  expires_in_hours?: number;
  share_abstinence?: boolean;
  share_spending_summary?: boolean;
  share_triggers?: boolean;
  share_prg?: boolean;
}

export interface SponsorPermissionsUpdate {
  share_abstinence?: boolean;
  share_spending_summary?: boolean;
  share_triggers?: boolean;
  share_prg?: boolean;
}

export interface SponsorLinkRead {
  id: string;
  sponsor_id: string | null;
  sponsee_id: string;
  invite_token: string | null;
  invite_expires_at?: string | null;
  status: SponsorLinkStatus;
  share_abstinence: boolean;
  share_spending_summary: boolean;
  share_triggers: boolean;
  share_prg: boolean;
  created_at?: string;
}

export interface SponsorViewSummary {
  sponsee_id: string;
  sponsee_display_name: string;
  month_year: string;
  abstinence: StreakSummary | null;
  spending_summary: {
    month_year: string;
    effective_monthly_income: string;
    fixed_essentials_total: string;
    variable_total: string;
    debt_payment_total: string;
    savings_total: string;
    unallocated_surplus: string;
  } | null;
  trigger_patterns: TriggerPatternSummary | null;
  prg_solvency: SolvencySummary | null;
  prg_markdown: string | null;
}

export interface NotepadUpdate {
  content: string;
}

export interface NotepadRead {
  id: string;
  user_id: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export type CreditBureau = "equifax" | "transunion" | "experian" | "other";

export interface CreditScoreCreate {
  recorded_date: string;
  score: number;
  bureau?: CreditBureau;
  notes?: string;
}

export interface CreditScoreUpdate {
  recorded_date?: string | null;
  score?: number | null;
  bureau?: CreditBureau | null;
  notes?: string | null;
}

export interface CreditScoreRead {
  id: string;
  user_id: string;
  recorded_date: string;
  score: number;
  bureau: CreditBureau;
  notes: string;
}

export interface RecurringPaymentCreate {
  name: string;
  amount: string;
  due_day: number;
  category_name?: string;
  payment_method?: PaymentMethod;
  payment_account_id?: string | null;
  autopay?: boolean;
  is_active?: boolean;
  notes?: string;
}

export interface RecurringPaymentUpdate {
  name?: string | null;
  amount?: string | null;
  due_day?: number | null;
  category_name?: string | null;
  payment_method?: PaymentMethod | null;
  payment_account_id?: string | null;
  autopay?: boolean | null;
  is_active?: boolean | null;
  notes?: string | null;
}

export interface RecurringPaymentRead {
  id: string;
  user_id: string;
  name: string;
  amount: string;
  due_day: number;
  category_name: string;
  payment_method: PaymentMethod | string;
  payment_account_id: string | null;
  autopay: boolean;
  is_active: boolean;
  notes: string;
}

export interface RecurringPaymentLogRequest {
  month_year: string;
  paid_date?: string | null;
  amount?: string | null;
  notes?: string | null;
}

export type SuggestionField =
  | "merchant"
  | "transaction_notes"
  | "category_name"
  | "recurring_name"
  | "recurring_notes"
  | "gig_label"
  | "income_source_name"
  | "institution"
  | "creditor_name"
  | "investment_account"
  | "investment_ticker";

export interface SuggestionItem {
  value: string;
  count: number;
  hint?: string | null;
}

export interface SuggestionListResponse {
  field: SuggestionField;
  query: string;
  items: SuggestionItem[];
}

export interface MerchantSummaryItem {
  name: string;
  transaction_count: number;
  recurring_count: number;
  last_category?: string | null;
  categories?: string[];
}

export interface MerchantMergeRequest {
  source_names: string[];
  target_name: string;
  include_recurring?: boolean;
}

export interface MerchantMergeResult {
  target_name: string;
  merged_sources: string[];
  transactions_updated: number;
  recurring_updated: number;
}

export type ReceiptProvider = "default" | "mock" | "vision_llm";

export interface AISettingsRead {
  ai_receipt_provider: ReceiptProvider;
  ai_base_url: string;
  ai_vision_model: string;
  has_api_key: boolean;
  api_key_hint: string;
  server_default_provider: "mock" | "vision_llm";
  effective_provider: "mock" | "vision_llm";
}

export interface AISettingsUpdate {
  ai_receipt_provider: ReceiptProvider;
  ai_base_url?: string;
  ai_vision_model?: string;
  ai_api_key?: string | null;
  clear_api_key?: boolean;
}

export interface AIWarmupRead {
  status: "ready" | "mock";
  provider: "mock" | "vision_llm";
  model: string;
  base_url: string;
  latency_ms: number;
  message: string;
}

export interface ReportKpiItem {
  label: string;
  value: string;
  sublabel?: string;
  tone?: "neutral" | "positive" | "danger" | "accent";
}

export interface ReportSheetInput {
  name: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export interface PdfReportRequest {
  title: string;
  subtitle?: string;
  period_label?: string;
  currency?: string;
  member_name?: string;
  kpis?: ReportKpiItem[];
  sheets: ReportSheetInput[];
}

export interface MonthlyMetricPoint {
  month_year: string;
  is_projected: boolean;
  income: string;
  expenses: string;
  debts: string;
  savings: string;
  investments: string;
  net_worth: string;
}

export interface MonthlySeriesResponse {
  start_month: string;
  end_month: string;
  anchor_month: string;
  points: MonthlyMetricPoint[];
}
