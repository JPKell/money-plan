import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OverviewDashboard } from "../src/components/OverviewDashboard";

describe("OverviewDashboard", () => {
  it("renders multi-series graph, report tabs, and triggers Excel/PDF/TXT exports", () => {
    const onNotify = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:mock"),
      revokeObjectURL: vi.fn(),
    });

    render(
      <OverviewDashboard
        data={{
          monthYear: "2026-11",
          currency: "USD",
          displayName: "Alex",
          cashFlow: {
            month_year: "2026-11",
            normalized_monthly_net_income: "4000.00",
            actual_monthly_income: "4000.00",
            total_monthly_expenses: "1200.00",
            net_monthly_cash_flow: "2800.00",
            effective_hourly_take_home_rate: null,
            streams: [],
          },
          incomeSources: [],
          paychecks: [],
          gigJobs: [],
          plan: {
            id: "p1",
            user_id: "u1",
            month_year: "2026-11",
            computed_monthly_net_income: "4000.00",
            income_override_amount: null,
            effective_monthly_income: "4000.00",
            daily_limit: null,
            weekly_limit: null,
            fixed_essentials_total: "1200.00",
            variable_total: "400.00",
            debt_payment_total: "200.00",
            savings_total: "300.00",
            total_planned_allocations: "2100.00",
            unallocated_surplus: "1900.00",
            categories: [
              {
                id: "c1",
                plan_id: "p1",
                user_id: "u1",
                parent_category_id: null,
                name: "Housing",
                type: "fixed_essential",
                planned_amount: "1200.00",
                sort_order: 1,
                is_system_template: true,
                is_archived: false,
              },
            ],
          },
          transactions: [],
          debts: [],
          solvency: null,
          amortization: null,
          netWorth: {
            total_savings: "1500.00",
            total_investments: "3500.00",
            total_assets: "5000.00",
            total_unsecured_debt: "0.00",
            net_worth: "5000.00",
          },
          savingsGoals: [],
          investments: [],
          growthProjection: null,
          streaks: null,
          triggerSummary: null,
        }}
        onNavigateTab={vi.fn()}
        onNotify={onNotify}
      />,
    );

    expect(screen.getByRole("img", { name: /Multi-Metric Graph \(/ })).toBeTruthy();
    expect(screen.getByTestId("diverging-total-income")).toBeTruthy();
    expect(screen.getByLabelText("Multi-Metric Past Months")).toBeTruthy();
    expect(screen.getByLabelText("Multi-Metric Future Months")).toBeTruthy();
    expect(screen.getByLabelText("Financial Reports Start Date")).toBeTruthy();
    expect(screen.getByLabelText("Financial Reports End Date")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Export Excel (.xls)" }));
    fireEvent.click(screen.getByRole("button", { name: "Export PDF (.pdf)" }));
    fireEvent.click(screen.getByRole("button", { name: "Export TXT (.txt)" }));
    expect(onNotify).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByRole("tab", { name: "Debts" }));
    expect(screen.getByText(/0 active account\(s\)/)).toBeTruthy();
  });

  it("attributes cross-month category IDs via category_name and retains unmatched expenses in Categories report", () => {
    render(
      <OverviewDashboard
        data={{
          monthYear: "2026-05",
          currency: "USD",
          cashFlow: null,
          incomeSources: [],
          paychecks: [],
          gigJobs: [],
          plan: {
            id: "p-may",
            user_id: "u1",
            month_year: "2026-05",
            computed_monthly_net_income: "4000.00",
            income_override_amount: null,
            effective_monthly_income: "4000.00",
            daily_limit: null,
            weekly_limit: null,
            fixed_essentials_total: "0.00",
            variable_total: "300.00",
            debt_payment_total: "0.00",
            savings_total: "0.00",
            total_planned_allocations: "300.00",
            unallocated_surplus: "3700.00",
            categories: [
              {
                id: "may-groc",
                plan_id: "p-may",
                user_id: "u1",
                parent_category_id: null,
                name: "Groceries",
                type: "variable",
                planned_amount: "300.00",
                sort_order: 1,
                is_system_template: true,
                is_archived: false,
              },
            ],
          },
          transactions: [
            {
              id: "tx-1",
              user_id: "u1",
              category_id: "apr-groc",
              category_name: "Groceries",
              receipt_id: null,
              date: "2026-05-09",
              amount: "95.00",
              merchant: "May Market",
              is_unsecured_debt: false,
              notes: "",
            },
            {
              id: "tx-2",
              user_id: "u1",
              category_id: "orphan-id",
              receipt_id: null,
              date: "2026-05-10",
              amount: "20.00",
              merchant: "Misc",
              is_unsecured_debt: false,
              notes: "",
            },
          ],
          debts: [],
          solvency: null,
          amortization: null,
          netWorth: null,
          savingsGoals: [],
          investments: [],
          growthProjection: null,
          streaks: null,
          triggerSummary: null,
        }}
        onNavigateTab={vi.fn()}
      />,
    );

    expect(screen.getAllByText("$95.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$205.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Uncategorized").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$20.00").length).toBeGreaterThan(0);
  });
});
