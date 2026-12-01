/**
 * Purpose: Verify hourly/per-second rate math, dynamic decimal precision, itemized rendering, and 1-second live ticking for InvestmentDebtTicker.
 * Role: test
 * Patterns: contract-first-test
 * Tests: frontend/tests/InvestmentDebtTicker.test.tsx
 * Invariants: Fake timers verify deterministic per-second value increments across investments and active debts.
 */

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InvestmentDebtTicker,
  computeDailyRate,
  computeHourlyRate,
  computePerSecondRate,
  tickerDecimalPlaces,
} from "../src/components/InvestmentDebtTicker";
import type { DebtRead, InvestmentHoldingRead } from "../src/types/api";

const SAMPLE_INVESTMENTS: InvestmentHoldingRead[] = [
  {
    id: "inv-1",
    user_id: "u1",
    linked_category_id: null,
    account_name: "TFSA",
    asset_class: "etf",
    ticker_or_label: "XEQT",
    current_value: "10000.00",
    expected_annual_return_pct: "8.76",
    monthly_contribution: "250.00",
    currency: "USD",
    compounding_frequency: "monthly",
    created_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "inv-2",
    user_id: "u1",
    linked_category_id: null,
    account_name: "RRSP",
    asset_class: "stock",
    ticker_or_label: "VTI",
    current_value: "500.00",
    expected_annual_return_pct: "5.00",
    monthly_contribution: "50.00",
    currency: "USD",
    compounding_frequency: "monthly",
    created_at: "2026-01-01T00:00:00Z",
  },
];

const SAMPLE_DEBTS: DebtRead[] = [
  {
    id: "debt-1",
    user_id: "u1",
    creditor_name: "Visa Platinum",
    debt_type: "credit_card",
    balance: "4380.00",
    apr: "20.00",
    min_payment: "120.00",
    planned_payment: "250.00",
    target_payoff_date: null,
    status: "active",
  },
  {
    id: "debt-2",
    user_id: "u1",
    creditor_name: "Old Paid Card",
    debt_type: "credit_card",
    balance: "0.00",
    apr: "19.99",
    min_payment: "0.00",
    planned_payment: "0.00",
    target_payoff_date: null,
    status: "paid_off",
  },
];

describe("InvestmentDebtTicker", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("computes accurate hourly/daily/per-second rates and extends decimals so every second increments", () => {
    // $10,000 at 8.76% => $876/yr => $2.40/day => $0.10/hr exactly (876 / 8760)
    expect(computeHourlyRate(10000, 8.76)).toBeCloseTo(0.1, 8);
    expect(computeDailyRate(10000, 8.76)).toBeCloseTo(2.4, 8);
    expect(computePerSecondRate(10000, 8.76)).toBeCloseTo(0.1 / 3600, 10);

    // Small balance $500 at 5% => $25/yr => ~7.93e-7 / sec => needs >= 8 decimals so each second ticks
    const smallPerSec = computePerSecondRate(500, 5);
    const decimals = tickerDecimalPlaces(smallPerSec);
    expect(decimals).toBeGreaterThanOrEqual(8);
    expect(smallPerSec * Math.pow(10, decimals)).toBeGreaterThanOrEqual(10);
  });

  it("renders itemized investments and active debts and ticks values upward every second", () => {
    vi.useFakeTimers();
    const onNavigateTab = vi.fn();

    render(
      <InvestmentDebtTicker
        currency="USD"
        investments={SAMPLE_INVESTMENTS}
        debts={SAMPLE_DEBTS}
        onNavigateTab={onNavigateTab}
      />,
    );

    // Itemized investments and active debt appear; paid_off debt is excluded from active cost list
    expect(screen.getByText("XEQT")).toBeTruthy();
    expect(screen.getByText("VTI")).toBeTruthy();
    expect(screen.getByText("Visa Platinum")).toBeTruthy();
    expect(screen.queryByText("Old Paid Card")).toBeNull();

    // $10,000 @ 8.76% => +$0.1000/hr & +$2.40/day; $4,380 @ 20% => $876/yr => -$0.1000/hr & -$2.40/day
    expect(screen.getByTestId("inv-hourly-inv-1").textContent).toContain("+$0.1000/hr");
    expect(screen.getByTestId("inv-daily-inv-1").textContent).toContain("+$2.40/day");
    expect(screen.getByTestId("debt-hourly-debt-1").textContent).toContain("-$0.1000/hr");
    expect(screen.getByTestId("debt-daily-debt-1").textContent).toContain("-$2.40/day");
    expect(screen.getByTestId("total-inv-daily").textContent).toContain("+$2.47/day");
    expect(screen.getByTestId("total-debt-daily").textContent).toContain("-$2.40/day");

    const invBefore = screen.getByTestId("inv-live-inv-1").textContent ?? "";
    const debtBefore = screen.getByTestId("debt-live-debt-1").textContent ?? "";
    expect(invBefore).toContain("$10,000.000000");
    expect(debtBefore).toContain("$4,380.000000");

    // Advance 1 second -> both investment and debt live values strictly increase
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    const invAfter1s = screen.getByTestId("inv-live-inv-1").textContent ?? "";
    const debtAfter1s = screen.getByTestId("debt-live-debt-1").textContent ?? "";
    expect(invAfter1s).not.toEqual(invBefore);
    expect(debtAfter1s).not.toEqual(debtBefore);

    const parseMoney = (s: string) => Number(s.replace(/[^0-9.-]/g, ""));
    expect(parseMoney(invAfter1s)).toBeGreaterThan(parseMoney(invBefore));
    expect(parseMoney(debtAfter1s)).toBeGreaterThan(parseMoney(debtBefore));

    // Advance another second -> increases again
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    const invAfter2s = screen.getByTestId("inv-live-inv-1").textContent ?? "";
    expect(parseMoney(invAfter2s)).toBeGreaterThan(parseMoney(invAfter1s));

    // Pause freezes ticker
    fireEvent.click(screen.getByRole("button", { name: "Pause Ticker" }));
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId("inv-live-inv-1").textContent).toEqual(invAfter2s);

    // Resume continues ticking
    fireEvent.click(screen.getByRole("button", { name: "Resume Ticker" }));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(parseMoney(screen.getByTestId("inv-live-inv-1").textContent ?? "")).toBeGreaterThan(
      parseMoney(invAfter2s),
    );
  });

  it("renders empty states with quick navigation links to Wealth and Debts", () => {
    const onNavigateTab = vi.fn();
    render(
      <InvestmentDebtTicker
        currency="USD"
        investments={[]}
        debts={[]}
        onNavigateTab={onNavigateTab}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add Investments" }));
    expect(onNavigateTab).toHaveBeenCalledWith("wealth");

    fireEvent.click(screen.getByRole("button", { name: "Add Debts" }));
    expect(onNavigateTab).toHaveBeenCalledWith("debts");
  });
});
