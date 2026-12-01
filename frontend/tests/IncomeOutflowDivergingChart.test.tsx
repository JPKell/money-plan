import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { IncomeOutflowDivergingChart } from "../src/components/IncomeOutflowDivergingChart";

describe("IncomeOutflowDivergingChart", () => {
  it("renders left income bars, right outflow bars, bottom totals, and surplus/shortfall", () => {
    render(
      <IncomeOutflowDivergingChart
        currency="CAD"
        monthYear="2026-11"
        cashFlow={{
          month_year: "2026-11",
          normalized_monthly_net_income: "4500.00",
          actual_monthly_income: "4200.00",
          total_monthly_expenses: "3100.00",
          net_monthly_cash_flow: "1100.00",
          effective_hourly_take_home_rate: null,
          streams: [
            {
              source_id: "s1",
              name: "Main Job",
              pay_structure: "biweekly_variable",
              projection_mode: "rolling_average",
              normalized_monthly_net: "4500.00",
              average_net_paycheck: "2076.92",
              effective_hourly_rate: null,
              actual_month_total: "4200.00",
            },
          ],
        }}
        plan={{
          id: "p1",
          user_id: "u1",
          month_year: "2026-11",
          computed_monthly_net_income: "4500.00",
          income_override_amount: null,
          effective_monthly_income: "4500.00",
          daily_limit: null,
          weekly_limit: null,
          fixed_essentials_total: "2000.00",
          variable_total: "800.00",
          debt_payment_total: "300.00",
          savings_total: "500.00",
          total_planned_allocations: "3600.00",
          unallocated_surplus: "900.00",
          categories: [
            {
              id: "c1",
              plan_id: "p1",
              user_id: "u1",
              parent_category_id: null,
              name: "Rent",
              type: "fixed_essential",
              planned_amount: "2000.00",
              sort_order: 1,
              is_system_template: true,
              is_archived: false,
            },
          ],
        }}
        transactions={[
          {
            id: "t1",
            user_id: "u1",
            category_id: "c1",
            category_name: "Rent",
            receipt_id: null,
            date: "2026-11-01",
            amount: "2000.00",
            merchant: "Landlord",
            is_unsecured_debt: false,
            notes: "",
          },
          {
            id: "t2",
            user_id: "u1",
            category_id: null,
            receipt_id: null,
            date: "2026-11-10",
            amount: "500.00",
            merchant: "Debt Payment: Visa",
            transaction_kind: "debt_payment",
            is_unsecured_debt: false,
            notes: "debt_id:d1",
          },
        ]}
      />,
    );

    expect(screen.getByTestId("diverging-total-income").textContent).toContain("4,200.00");
    expect(screen.getByTestId("diverging-total-outflow").textContent).toContain("2,500.00");
    expect(screen.getByTestId("diverging-net-badge").textContent).toContain("Surplus:");
    expect(screen.getByTestId("diverging-net-badge").textContent).toContain("1,700.00");

    // Switch to Planned mode
    fireEvent.click(screen.getByRole("button", { name: "Planned" }));
    expect(screen.getByTestId("diverging-total-income").textContent).toContain("4,500.00");
    expect(screen.getByTestId("diverging-total-outflow").textContent).toContain("3,600.00");
    expect(screen.getByTestId("diverging-net-badge").textContent).toContain("900.00");
  });

  it("shows Shortfall when outflow exceeds income", () => {
    render(
      <IncomeOutflowDivergingChart
        currency="CAD"
        monthYear="2026-11"
        cashFlow={{
          month_year: "2026-11",
          normalized_monthly_net_income: "1000.00",
          actual_monthly_income: "1000.00",
          total_monthly_expenses: "1500.00",
          net_monthly_cash_flow: "-500.00",
          effective_hourly_take_home_rate: null,
          streams: [],
        }}
        plan={null}
        transactions={[
          {
            id: "t1",
            user_id: "u1",
            category_id: null,
            receipt_id: null,
            date: "2026-11-05",
            amount: "1500.00",
            merchant: "Rent",
            is_unsecured_debt: false,
            notes: "",
          },
        ]}
      />,
    );

    expect(screen.getByTestId("diverging-net-badge").textContent).toContain("Shortfall:");
    expect(screen.getByTestId("diverging-net-badge").textContent).toContain("500.00");
  });
});
