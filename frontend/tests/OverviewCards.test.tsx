import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OverviewCards } from "../src/components/OverviewCards";

describe("OverviewCards", () => {
  it("renders formatted cash flow, net worth, debt-free date, and streak KPIs", () => {
    render(
      <OverviewCards
        currency="USD"
        normalizedMonthlyIncome="4250.00"
        netMonthlyCashFlow="1100.00"
        netWorth="9500.00"
        currentStreakDays={14}
        debtFreeDate="2028-06-01"
      />,
    );
    expect(screen.getByText("$4,250.00")).toBeTruthy();
    expect(screen.getByText("$9,500.00")).toBeTruthy();
    expect(screen.getByText("2028-06-01")).toBeTruthy();
    expect(screen.getByText("14 days")).toBeTruthy();
    // Top KPI cards are flat and non-collapsible
    expect(screen.queryByRole("button")).toBeNull();
  });
});
