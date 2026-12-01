import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PressureReliefPanel } from "../src/components/PressureReliefPanel";

describe("PressureReliefPanel", () => {
  it("displays full PRG meeting data without duplicate debt-add form and runs PRG tools", async () => {
    const onSolveTargetDate = vi.fn(async () => true);
    const onSimulateWhatIf = vi.fn(async () => true);
    const onNavigateDebts = vi.fn();

    render(
      <PressureReliefPanel
        currency="CAD"
        monthYear="2026-11"
        isAuthenticated={true}
        debts={[
          {
            id: "d-1",
            user_id: "u-1",
            creditor_name: "TD Visa",
            debt_type: "credit_card",
            balance: "2500.00",
            apr: "21.99",
            min_payment: "60.00",
            planned_payment: "150.00",
            target_payoff_date: null,
            status: "active",
          },
        ]}
        solvency={{
          month_year: "2026-11",
          monthly_net_income: "4000.00",
          fixed_essentials: "1800.00",
          total_debt_balance: "2500.00",
          total_min_debt_payments: "60.00",
          total_planned_debt_payments: "150.00",
          net_monthly_margin: "2200.00",
          debt_to_income_ratio: "1.50",
        }}
        amortization={null}
        targetSolution={{
          target_date: "2028-11-01",
          target_months: 24,
          required_monthly_payment: "129.85",
          minimum_payment_floor: "60.00",
          projected_total_interest: "616.40",
          solvency_margin: "900.00",
          is_feasible: true,
          shortfall_to_goal: "0.00",
        }}
        whatIfResult={null}
        prg={null}
        onNavigateDebts={onNavigateDebts}
        onSimulateRollover={vi.fn(async () => true)}
        onSolveTargetDate={onSolveTargetDate}
        onSimulateWhatIf={onSimulateWhatIf}
        onExportPrg={vi.fn(async () => true)}
      />,
    );

    // No duplicate Quick-Add Unsecured Debt form
    expect(screen.queryByText(/Quick-Add Unsecured Debt/i)).toBeNull();
    // Full debt portfolio table visible directly on PRG screen
    expect(screen.getByText("TD Visa")).toBeTruthy();
    expect(screen.getByText("1.5%")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Manage Debts/ }));
    expect(onNavigateDebts).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Solve Required Payment" }));
    });
    expect(onSolveTargetDate).toHaveBeenCalledWith("2028-11-01", "avalanche");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Simulate What-If Impact" }));
    });
    expect(onSimulateWhatIf).toHaveBeenCalledWith(
      expect.objectContaining({ delta_monthly_payment: "100.00" }),
    );
  });
});
