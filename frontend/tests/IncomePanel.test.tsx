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

  it("supports default and per-entry target accounts on streams, paychecks, gig jobs, and inline edits", async () => {
    const onCreateSource = vi.fn(async () => true);
    const onUpdateSource = vi.fn(async () => true);
    const onRecordPaycheck = vi.fn(async () => true);
    const onUpdatePaycheck = vi.fn(async () => true);
    const onRecordGigJob = vi.fn(async () => true);
    const onUpdateGigJob = vi.fn(async () => true);

    render(
      <IncomePanel
        currency="CAD"
        monthYear="2026-11"
        isAuthenticated={true}
        accounts={[
          {
            id: "acc-cheq",
            user_id: "u-1",
            name: "TD Chequing",
            account_type: "checking",
            institution: "TD",
            last_four: "1234",
            current_balance: "500.00",
            credit_limit: null,
            currency: "CAD",
            is_active: true,
            notes: "",
          },
          {
            id: "acc-cash",
            user_id: "u-1",
            name: "Cash Wallet",
            account_type: "cash",
            institution: "",
            last_four: "",
            current_balance: "100.00",
            credit_limit: null,
            currency: "CAD",
            is_active: true,
            notes: "",
          },
        ]}
        sources={[
          {
            id: "src-1",
            user_id: "u-1",
            name: "Main Employer",
            pay_structure: "biweekly_variable",
            fixed_monthly_amount: null,
            target_weekly_hours: null,
            lookback_days: 90,
            projection_mode: "rolling_average",
            payment_account_id: "acc-cheq",
            is_active: true,
            created_at: "2026-11-01T00:00:00Z",
          },
        ]}
        paychecks={[
          {
            id: "pc-1",
            user_id: "u-1",
            income_source_id: "src-1",
            payment_account_id: "acc-cheq",
            pay_date: "2026-11-01",
            net_amount: "1500.00",
            gross_amount: null,
            hours_worked: null,
          },
        ]}
        gigJobs={[
          {
            id: "gig-1",
            user_id: "u-1",
            income_source_id: "src-1",
            payment_account_id: "acc-cash",
            job_date: "2026-11-05",
            label: "Tutoring",
            hourly_rate: null,
            hours_worked: null,
            net_amount: "80.00",
            currency: "CAD",
            base_currency_amount: "80.00",
          },
        ]}
        cashFlow={null}
        shortfallForecast={null}
        onCreateSource={onCreateSource}
        onUpdateSource={onUpdateSource}
        onRecordPaycheck={onRecordPaycheck}
        onUpdatePaycheck={onUpdatePaycheck}
        onRecordGigJob={onRecordGigJob}
        onUpdateGigJob={onUpdateGigJob}
        onForecastShortfall={vi.fn(async () => true)}
      />,
    );

    // Paycheck form auto-selects stream's default target account
    const payAccountSelect = screen.getByLabelText("Paycheck Target Account") as HTMLSelectElement;
    expect(payAccountSelect.value).toBe("acc-cheq");

    // Record paycheck inheriting default target account
    fireEvent.change(screen.getByLabelText("Net Paycheck Amount"), { target: { value: "1550" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record Paycheck" }));
    });
    expect(onRecordPaycheck).toHaveBeenCalledWith(
      expect.objectContaining({
        income_source_id: "src-1",
        payment_account_id: "acc-cheq",
        net_amount: "1550",
      }),
    );

    // Override target account to Cash Wallet on gig job
    fireEvent.change(screen.getByLabelText("Gig Net Amount"), { target: { value: "75" } });
    fireEvent.change(screen.getByLabelText("Gig Target Account"), {
      target: { value: "acc-cash" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record Gig Job" }));
    });
    expect(onRecordGigJob).toHaveBeenCalledWith(
      expect.objectContaining({
        net_amount: "75",
        payment_account_id: "acc-cash",
      }),
    );

    // Add new income source with default target account
    fireEvent.change(screen.getByLabelText("Income Source Name"), {
      target: { value: "Weekend Shifts" },
    });
    fireEvent.change(screen.getByLabelText("Source Target Account"), {
      target: { value: "acc-cash" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Income Source" }));
    });
    expect(onCreateSource).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Weekend Shifts",
        payment_account_id: "acc-cash",
      }),
    );

    // Recorded entries and configured streams display target account names
    expect(screen.getAllByText(/→ TD Chequing/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/→ Cash Wallet/)).toBeTruthy();

    // Inline edit paycheck target account
    const editButtons = screen.getAllByRole("button", { name: "Edit" });
    fireEvent.click(editButtons[0]!);
    fireEvent.change(screen.getByLabelText("Edit paycheck target account"), {
      target: { value: "acc-cash" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save Paycheck" }));
    });
    expect(onUpdatePaycheck).toHaveBeenCalledWith(
      "pc-1",
      expect.objectContaining({ payment_account_id: "acc-cash" }),
    );
  });
});
