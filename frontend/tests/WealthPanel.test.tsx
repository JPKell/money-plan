import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WealthPanel } from "../src/components/WealthPanel";

describe("WealthPanel", () => {
  it("creates savings goals, allocates surplus, and forecasts compound growth", async () => {
    const onCreateSavingsGoal = vi.fn(async () => true);
    const onAllocateSurplus = vi.fn(async () => true);
    const onForecastGrowth = vi.fn(async () => true);

    render(
      <WealthPanel
        currency="USD"
        monthYear="2026-11"
        isAuthenticated={true}
        netWorth={{
          total_savings: "2000.00",
          total_investments: "8000.00",
          total_assets: "10000.00",
          total_unsecured_debt: "1500.00",
          net_worth: "8500.00",
        }}
        savingsGoals={[]}
        surplusPlan={null}
        investments={[]}
        growthProjection={{
          years: 10,
          starting_value: "8000.00",
          total_monthly_contribution: "200.00",
          ending_value: "50700.00",
          total_principal_contributed: "32000.00",
          total_compounded_returns: "18700.00",
          timeline: [
            {
              year: 1,
              total_value: "11000.00",
              total_principal_contributed: "10400.00",
              compounded_returns: "600.00",
            },
          ],
          allocation_by_asset_class: [
            { asset_class: "etf", current_value: "8000.00", allocation_pct: "100.00" },
          ],
        }}
        onCreateSavingsGoal={onCreateSavingsGoal}
        onRecordContribution={vi.fn(async () => true)}
        onAllocateSurplus={onAllocateSurplus}
        onCreateInvestment={vi.fn(async () => true)}
        onRecordSnapshot={vi.fn(async () => true)}
        onForecastGrowth={onForecastGrowth}
      />,
    );

    fireEvent.change(screen.getByLabelText("Savings Goal Name"), {
      target: { value: "Prudent Reserve" },
    });
    fireEvent.change(screen.getByLabelText("Goal Target Amount"), {
      target: { value: "5000.00" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Savings Goal" }));
    });
    expect(onCreateSavingsGoal).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Prudent Reserve", target_amount: "5000.00" }),
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Calculate Surplus Split" }));
    });
    expect(onAllocateSurplus).toHaveBeenCalledWith(
      expect.objectContaining({ month_year: "2026-11", savings_pct: "50" }),
    );

    fireEvent.change(screen.getByLabelText("Forecast Horizon Years"), { target: { value: "20" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Forecast Years" }));
    });
    expect(onForecastGrowth).toHaveBeenCalledWith(20);
  });

  it("filters compound forecast by any single or combination of investments and calculates What-If scenarios", () => {
    render(
      <WealthPanel
        currency="USD"
        monthYear="2026-11"
        isAuthenticated={true}
        netWorth={null}
        savingsGoals={[]}
        surplusPlan={null}
        investments={[
          {
            id: "inv-a",
            user_id: "u1",
            linked_category_id: null,
            account_name: "TFSA",
            asset_class: "etf",
            ticker_or_label: "XEQT",
            current_value: "10000.00",
            expected_annual_return_pct: "10.00",
            monthly_contribution: "0.00",
            currency: "USD",
            compounding_frequency: "annually",
            created_at: "2026-01-01T00:00:00Z",
          },
          {
            id: "inv-b",
            user_id: "u1",
            linked_category_id: null,
            account_name: "RRSP",
            asset_class: "bond",
            ticker_or_label: "AGG",
            current_value: "5000.00",
            expected_annual_return_pct: "5.00",
            monthly_contribution: "0.00",
            currency: "USD",
            compounding_frequency: "annually",
            created_at: "2026-01-01T00:00:00Z",
          },
        ]}
        growthProjection={{
          years: 1,
          starting_value: "15000.00",
          total_monthly_contribution: "0.00",
          ending_value: "16250.00",
          total_principal_contributed: "15000.00",
          total_compounded_returns: "1250.00",
          timeline: [
            {
              year: 1,
              total_value: "16250.00",
              total_principal_contributed: "15000.00",
              compounded_returns: "1250.00",
            },
          ],
          allocation_by_asset_class: [],
        }}
        onCreateSavingsGoal={vi.fn(async () => true)}
        onRecordContribution={vi.fn(async () => true)}
        onAllocateSurplus={vi.fn(async () => true)}
        onCreateInvestment={vi.fn(async () => true)}
        onRecordSnapshot={vi.fn(async () => true)}
        onForecastGrowth={vi.fn(async () => true)}
      />,
    );

    // Initially showing All ($16,250.00 at 1y)
    expect(screen.getByTestId("forecast-ending-value").textContent).toContain("$16,250.00");

    // Click XEQT to filter to just XEQT ($10,000 @ 10% annually for 1y -> $11,000.00)
    fireEvent.click(screen.getByTestId("forecast-filter-inv-a"));
    expect(screen.getByTestId("forecast-ending-value").textContent).toContain("$11,000.00");

    // Click AGG to combine XEQT + AGG ($11,000 + $5,250 = $16,250.00)
    fireEvent.click(screen.getByTestId("forecast-filter-inv-b"));
    expect(screen.getByTestId("forecast-ending-value").textContent).toContain("$16,250.00");

    // Unselect XEQT to view just AGG ($5,000 @ 5% annually for 1y -> $5,250.00)
    fireEvent.click(screen.getByTestId("forecast-filter-inv-a"));
    expect(screen.getByTestId("forecast-ending-value").textContent).toContain("$5,250.00");

    // Click All to reset
    fireEvent.click(screen.getByTestId("forecast-filter-all"));
    expect(screen.getByTestId("forecast-ending-value").textContent).toContain("$16,250.00");

    // What-If Calculator: $1,000 at 10% compounded annually for 2 years = $1,210.00
    fireEvent.change(screen.getByLabelText("What-If Dollar Value"), { target: { value: "1000" } });
    fireEvent.change(screen.getByLabelText("What-If Interest Rate"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("What-If Years"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("What-If Monthly Contribution"), {
      target: { value: "0" },
    });
    fireEvent.change(screen.getByLabelText("What-If Compounding"), {
      target: { value: "annually" },
    });

    expect(screen.getByTestId("whatif-ending-value").textContent).toContain("$1,210.00");
    expect(screen.getByTestId("whatif-returns").textContent).toContain("$210.00");
  });
});
