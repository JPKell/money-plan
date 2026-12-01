import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BarChartCard, LineChartCard, MultiSeriesChartCard } from "../src/components/ProgressCharts";

describe("ProgressCharts", () => {
  it("renders bar chart values and empty fallback cleanly", () => {
    const { rerender } = render(
      <BarChartCard
        title="Debt Balances"
        currency="USD"
        data={[
          { label: "Visa", value: 2400, sublabel: "19.99% APR", tone: "danger" },
          { label: "Medical", value: 500, sublabel: "0% APR", tone: "primary" },
        ]}
      />,
    );

    expect(screen.getByRole("img", { name: "Debt Balances" })).toBeTruthy();
    expect(screen.getByText("$2,400.00")).toBeTruthy();

    rerender(<BarChartCard title="Debt Balances" data={[]} emptyMessage="No debts yet." />);
    expect(screen.getByText("No debts yet.")).toBeTruthy();
  });

  it("renders line chart SVG trajectory with start and end labels", () => {
    render(
      <LineChartCard
        title="Debt Payoff Trajectory"
        currency="USD"
        primaryLabel="Remaining Balance"
        points={[
          { label: "M1", value: 3000 },
          { label: "M6", value: 1500 },
          { label: "M12", value: 0 },
        ]}
      />,
    );

    expect(screen.getByRole("img", { name: "Debt Payoff Trajectory" })).toBeTruthy();
    expect(screen.getByText("M1")).toBeTruthy();
    expect(screen.getByText("M12")).toBeTruthy();
  });

  it("renders multi-series chart and toggles series and mode", () => {
    const onToggleSeries = vi.fn();
    const onModeChange = vi.fn();
    render(
      <MultiSeriesChartCard
        title="Multi-Metric Comparison"
        xLabels={["2026-10", "2026-11"]}
        series={[
          { id: "income", label: "Income", color: "#2563eb", values: [4000, 4200] },
          { id: "expenses", label: "Expenses", color: "#ef4444", values: [2500, 2100] },
        ]}
        activeSeriesIds={["income", "expenses"]}
        onToggleSeries={onToggleSeries}
        mode="bar"
        onModeChange={onModeChange}
      />,
    );

    expect(screen.getByRole("img", { name: "Multi-Metric Comparison" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Multi-Line" }));
    expect(onModeChange).toHaveBeenCalledWith("line");
    fireEvent.click(screen.getByText("Expenses"));
    expect(onToggleSeries).toHaveBeenCalledWith("expenses");
  });
});
