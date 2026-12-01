import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { IncomePanel } from "../src/components/IncomePanel";

describe("IncomePanel", () => {
  it("allows recording gig work with only $ amount, accepts whole hours on paycheck, and preserves inputs on error", async () => {
    const onCreateSource = vi.fn(async () => true);
    const onRecordPaycheck = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const onRecordGigJob = vi.fn(async () => true);
    const onForecastShortfall = vi.fn(async () => true);

    render(
      <IncomePanel
        currency="USD"
        monthYear="2026-11"
        isAuthenticated={true}
        sources={[
          {
            id: "src-1",
            user_id: "u-1",
            name: "Part-Time Shift",
            pay_structure: "hourly_variable",
            fixed_monthly_amount: null,
            target_weekly_hours: "25",
            lookback_days: 90,
            projection_mode: "hourly_extrapolation",
            is_active: true,
            created_at: "2026-11-01T00:00:00Z",
          },
        ]}
        paychecks={[]}
        gigJobs={[]}
        cashFlow={null}
        shortfallForecast={{
          effective_hourly_take_home_rate: "22.50",
          projected_weekly_pay: "495.00",
          projected_monthly_pay: "2145.00",
          weekly_expense_baseline: "600.00",
          weekly_surplus_or_shortfall: "-105.00",
          has_shortfall: true,
        }}
        onCreateSource={onCreateSource}
        onRecordPaycheck={onRecordPaycheck}
        onRecordGigJob={onRecordGigJob}
        onForecastShortfall={onForecastShortfall}
      />,
    );

    // Gig stream selector is visible by default; Gig label is tucked under optional details
    expect(screen.getByLabelText("Gig Source")).toBeTruthy();
    expect(screen.queryByLabelText("Gig Label")).toBeNull();

    // Gig work requires ONLY $ amount
    fireEvent.change(screen.getByLabelText("Gig Net Amount"), { target: { value: "125" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record Gig Job" }));
    });
    expect(onRecordGigJob).toHaveBeenCalledWith(
      expect.objectContaining({ net_amount: "125", label: "Gig / Bit Work" }),
    );

    // Whole hours on paycheck + preserve fields on failure
    const hoursInput = screen.getByLabelText("Paycheck Hours Worked") as HTMLInputElement;
    expect(hoursInput.step).toBe("any");
    fireEvent.change(screen.getByLabelText("Net Paycheck Amount"), { target: { value: "900" } });
    fireEvent.change(hoursInput, { target: { value: "40" } });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record Paycheck" }));
    });
    // Failed -> value still present
    expect((screen.getByLabelText("Net Paycheck Amount") as HTMLInputElement).value).toBe("900");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record Paycheck" }));
    });
    // Succeeded -> cleared
    expect((screen.getByLabelText("Net Paycheck Amount") as HTMLInputElement).value).toBe("");

    expect(screen.getByText(/Projected Weekly Shortfall/)).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Forecast Shortfall" }));
    });
    expect(onForecastShortfall).toHaveBeenCalledWith(
      expect.objectContaining({ income_source_id: "src-1" }),
    );
  });
});
