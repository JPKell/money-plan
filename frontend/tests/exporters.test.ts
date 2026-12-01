import { describe, expect, it } from "vitest";
import {
  buildExcelWorkbookXml,
  buildFinancialReportSheets,
  buildPdfDocument,
  buildTextReport,
  type FinancialExportData,
} from "../src/lib/exporters";

const SAMPLE_DATA: FinancialExportData = {
  monthYear: "2026-11",
  currency: "USD",
  cashFlow: {
    month_year: "2026-11",
    normalized_monthly_net_income: "4200.00",
    actual_monthly_income: "3800.00",
    total_monthly_expenses: "1200.00",
    net_monthly_cash_flow: "3000.00",
    effective_hourly_take_home_rate: "30.00",
    streams: [],
  },
  incomeSources: [],
  paychecks: [],
  gigJobs: [],
  plan: {
    id: "p1",
    user_id: "u1",
    month_year: "2026-11",
    computed_monthly_net_income: "4200.00",
    income_override_amount: null,
    effective_monthly_income: "4200.00",
    daily_limit: null,
    weekly_limit: null,
    fixed_essentials_total: "1500.00",
    variable_total: "400.00",
    debt_payment_total: "200.00",
    savings_total: "300.00",
    total_planned_allocations: "2400.00",
    unallocated_surplus: "1800.00",
    categories: [
      {
        id: "c1",
        plan_id: "p1",
        user_id: "u1",
        parent_category_id: null,
        name: "Groceries",
        type: "variable",
        planned_amount: "400.00",
        sort_order: 1,
        is_system_template: true,
        is_archived: false,
      },
    ],
  },
  transactions: [
    {
      id: "t1",
      user_id: "u1",
      category_id: "c1",
      receipt_id: null,
      date: "2026-11-10",
      amount: "85.50",
      merchant: "Market",
      is_unsecured_debt: false,
      notes: "",
    },
  ],
  debts: [
    {
      id: "d1",
      user_id: "u1",
      creditor_name: "Visa",
      debt_type: "credit_card",
      balance: "1200.00",
      apr: "18.00",
      min_payment: "40.00",
      planned_payment: "150.00",
      target_payoff_date: null,
      status: "active",
    },
  ],
  solvency: null,
  amortization: null,
  netWorth: {
    total_savings: "2000.00",
    total_investments: "5000.00",
    total_assets: "7000.00",
    total_unsecured_debt: "1200.00",
    net_worth: "5800.00",
  },
  savingsGoals: [],
  investments: [],
  growthProjection: null,
  streaks: null,
  triggerSummary: null,
};

describe("exporters", () => {
  it("builds multi-sheet Excel XML, aligned TXT, and valid PDF 1.4 bytes", () => {
    const sheets = buildFinancialReportSheets(SAMPLE_DATA, "all");
    expect(sheets.length).toBe(9);
    expect(sheets[1]?.name).toBe("Spending Categories");
    expect(sheets[1]?.rows[0]).toEqual(["Groceries", "variable", 400, 85.5, 314.5]);

    const xml = buildExcelWorkbookXml(sheets);
    expect(xml).toContain("<Workbook");
    expect(xml).toContain('ss:Name="Spending Categories"');
    expect(xml).toContain('ss:Name="Debts Report"');

    const txt = buildTextReport("Money Plan Report", "2026-11", sheets);
    expect(txt).toContain("Groceries");
    expect(txt).toContain("Visa");

    const pdfBytes = buildPdfDocument("Money Plan Report", "2026-11", sheets);
    const pdfText = new TextDecoder().decode(pdfBytes);
    expect(pdfText.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfText).toContain("Groceries");
    expect(pdfText.trim().endsWith("%%EOF")).toBe(true);
  });

  it("matches cross-month category IDs via category_name in category and expense sheets", () => {
    const sheets = buildFinancialReportSheets(
      {
        ...SAMPLE_DATA,
        transactions: [
          {
            id: "t-cross",
            user_id: "u1",
            category_id: "prev-month-groceries",
            category_name: "Groceries",
            receipt_id: null,
            date: "2026-11-12",
            amount: "50.00",
            merchant: "Cross Market",
            is_unsecured_debt: false,
            notes: "",
          },
          {
            id: "t-unknown",
            user_id: "u1",
            category_id: "orphan-id",
            receipt_id: null,
            date: "2026-11-13",
            amount: "12.00",
            merchant: "Mystery",
            is_unsecured_debt: false,
            notes: "",
          },
        ],
      },
      "expenses",
    );
    const expensesSheet = sheets[0];
    const categoriesSheet = sheets[1];
    expect(expensesSheet?.rows[0]?.[2]).toBe("Groceries");
    expect(categoriesSheet?.rows[0]).toEqual(["Groceries", "variable", 400, 50, 350]);
    expect(categoriesSheet?.rows[1]).toEqual(["Uncategorized", "other", 0, 12, -12]);
  });
});
