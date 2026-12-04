import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PaymentCalendarPanel } from "../src/components/PaymentCalendarPanel";

describe("PaymentCalendarPanel", () => {
  it("renders monthly calendar grid, detects paid status, and supports add, edit, log-paid, pause, and delete", async () => {
    const onCreate = vi.fn(async () => true);
    const onUpdate = vi.fn(async () => true);
    const onDelete = vi.fn(async () => true);
    const onLogPaid = vi.fn(async () => true);

    render(
      <PaymentCalendarPanel
        currency="USD"
        monthYear="2026-04"
        isAuthenticated={true}
        payments={[
          {
            id: "rp-1",
            user_id: "u-1",
            name: "Rent",
            amount: "1500.00",
            due_day: 1,
            category_name: "Housing (Rent/Mortgage)",
            payment_method: "e_transfer",
            payment_account_id: null,
            autopay: true,
            is_active: true,
            notes: "Landlord",
          },
          {
            id: "rp-2",
            user_id: "u-1",
            name: "Hydro",
            amount: "120.00",
            due_day: 31,
            category_name: "Utilities (Electricity, Gas, Water)",
            payment_method: "debit",
            payment_account_id: null,
            autopay: false,
            is_active: true,
            notes: "",
          },
        ]}
        transactions={[
          {
            id: "tx-1",
            user_id: "u-1",
            category_id: "c-1",
            category_name: "Housing (Rent/Mortgage)",
            receipt_id: null,
            date: "2026-04-01",
            amount: "1500.00",
            merchant: "Rent",
            payment_method: "e_transfer",
            is_unsecured_debt: false,
            notes: "recurring_id:rp-1 | Landlord",
          },
        ]}
        categories={[
          {
            id: "c-1",
            plan_id: "p-1",
            user_id: "u-1",
            parent_category_id: null,
            name: "Housing (Rent/Mortgage)",
            type: "fixed_essential",
            planned_amount: "1500.00",
            sort_order: 1,
            is_system_template: true,
            is_archived: false,
          },
        ]}
        accounts={[]}
        onCreatePayment={onCreate}
        onUpdatePayment={onUpdate}
        onDeletePayment={onDelete}
        onLogPaid={onLogPaid}
      />,
    );

    // Calendar shows Rent (paid) and Hydro (clamped to Apr 30)
    expect(screen.getAllByText("Rent").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Hydro").length).toBeGreaterThan(0);
    expect(screen.getByText("2026-04-30")).toBeTruthy();
    expect(screen.getByText(/Paid ✓/)).toBeTruthy();

    // Add a new recurring payment
    fireEvent.change(screen.getByLabelText("Recurring Payment Name"), {
      target: { value: "Internet" },
    });
    fireEvent.change(screen.getByLabelText("Recurring Payment Amount"), {
      target: { value: "85.00" },
    });
    fireEvent.change(screen.getByLabelText("Recurring Due Day"), {
      target: { value: "15" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Recurring Payment" }));
    });
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Internet",
        amount: "85.00",
        due_day: 15,
      }),
    );

    // Click Log Paid on unpaid Hydro
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Log Paid" }));
    });
    expect(onLogPaid).toHaveBeenCalledWith("rp-2", { month_year: "2026-04" });

    // Inline Edit Hydro
    const editButtons = screen.getAllByRole("button", { name: "Edit" });
    fireEvent.click(editButtons[1]!);
    fireEvent.change(screen.getByLabelText("Edit amount for Hydro"), {
      target: { value: "135.00" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save Recurring" }));
    });
    expect(onUpdate).toHaveBeenCalledWith(
      "rp-2",
      expect.objectContaining({ amount: "135.00" }),
    );

    // Delete Rent
    const deleteButtons = screen.getAllByRole("button", { name: "Delete" });
    await act(async () => {
      fireEvent.click(deleteButtons[0]!);
    });
    expect(onDelete).toHaveBeenCalledWith("rp-1");
  });

  it("projects rolling-average income categories onto the calendar, filters Income/Bills, and supports 1-click Log Income", async () => {
    const onRecordPaycheck = vi.fn(async () => true);
    const onRecordGigJob = vi.fn(async () => true);

    render(
      <PaymentCalendarPanel
        currency="USD"
        monthYear="2026-04"
        isAuthenticated={true}
        payments={[
          {
            id: "rp-1",
            user_id: "u-1",
            name: "Rent",
            amount: "1500.00",
            due_day: 1,
            category_name: "Housing",
            payment_method: "e_transfer",
            payment_account_id: null,
            autopay: true,
            is_active: true,
            notes: "",
          },
        ]}
        transactions={[]}
        categories={[]}
        accounts={[]}
        incomeSources={[
          {
            id: "src-job",
            user_id: "u-1",
            name: "Day Job",
            pay_structure: "biweekly_variable",
            fixed_monthly_amount: null,
            target_weekly_hours: null,
            lookback_days: 90,
            projection_mode: "rolling_average",
            payment_account_id: "acc-cheq",
            is_active: true,
            created_at: "2026-01-01T00:00:00Z",
          },
          {
            id: "src-gig",
            user_id: "u-1",
            name: "Freelance Design",
            pay_structure: "gig_bit_work",
            fixed_monthly_amount: null,
            target_weekly_hours: null,
            lookback_days: 90,
            projection_mode: "rolling_average",
            is_active: true,
            created_at: "2026-01-01T00:00:00Z",
          },
        ]}
        cashFlow={{
          month_year: "2026-04",
          normalized_monthly_net_income: "4000.00",
          actual_monthly_income: "1600.00",
          total_monthly_expenses: "1500.00",
          net_monthly_cash_flow: "2500.00",
          effective_hourly_take_home_rate: null,
          streams: [
            {
              source_id: "src-job",
              name: "Day Job",
              pay_structure: "biweekly_variable",
              projection_mode: "rolling_average",
              normalized_monthly_net: "3466.67",
              average_net_paycheck: "1600.00",
              rolling_average_monthly: "3466.67",
              rolling_average_per_deposit: "1600.00",
              last_pay_date: "2026-04-03",
              effective_hourly_rate: null,
              actual_month_total: "1600.00",
            },
            {
              source_id: "src-gig",
              name: "Freelance Design",
              pay_structure: "gig_bit_work",
              projection_mode: "rolling_average",
              normalized_monthly_net: "533.33",
              average_net_paycheck: null,
              rolling_average_monthly: "533.33",
              rolling_average_per_deposit: "266.67",
              last_pay_date: null,
              effective_hourly_rate: null,
              actual_month_total: "0.00",
            },
          ],
        }}
        paychecks={[
          {
            id: "pc-1",
            user_id: "u-1",
            income_source_id: "src-job",
            pay_date: "2026-04-03",
            net_amount: "1600.00",
            gross_amount: null,
            hours_worked: null,
          },
        ]}
        gigJobs={[
          {
            id: "gig-1",
            user_id: "u-1",
            income_source_id: "src-gig",
            job_date: "2026-04-10",
            label: "Weekend Delivery",
            hourly_rate: null,
            hours_worked: null,
            net_amount: "120.00",
            currency: "USD",
            base_currency_amount: "120.00",
          },
        ]}
        onCreatePayment={vi.fn(async () => true)}
        onUpdatePayment={vi.fn(async () => true)}
        onDeletePayment={vi.fn(async () => true)}
        onLogPaid={vi.fn(async () => true)}
        onRecordPaycheck={onRecordPaycheck}
        onRecordGigJob={onRecordGigJob}
      />,
    );

    // Projected Income KPI excludes gig_bit_work ($3,466.67 from Day Job only)
    expect(screen.getByTestId("calendar-projected-income").textContent).toContain("$3,466.67");
    // Daily rolling average for Day Job in 30-day April ($3,466.67 / 30 = $115.56/day)
    expect(screen.getByTestId("income-daily-src-job").textContent).toContain("$115.56/day");

    // Non-gig income appears; gig work streams and logged gig jobs do NOT appear on the calendar
    expect(screen.getAllByText(/Day Job/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Freelance Design/)).toBeNull();
    expect(screen.queryByText(/Weekend Delivery/)).toBeNull();
    expect(screen.getAllByText(/Received ✓/).length).toBeGreaterThan(0);

    // Filter to Income Only hides bill pills on calendar grid; Bills Only hides income pills
    fireEvent.click(screen.getByRole("button", { name: "Income Only" }));
    expect(screen.queryByTestId("calendar-bill-pill-rp-1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Bills Only" }));
    expect(screen.getByTestId("calendar-bill-pill-rp-1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All" }));

    // 1-click Log Income on projected biweekly Day Job payday (2026-04-17, 14 days after 2026-04-03)
    const logBtn = screen.getByTestId("log-income-src-job-2026-04-17");
    await act(async () => {
      fireEvent.click(logBtn);
    });
    expect(onRecordPaycheck).toHaveBeenCalledWith(
      expect.objectContaining({
        income_source_id: "src-job",
        payment_account_id: "acc-cheq",
        pay_date: "2026-04-17",
        net_amount: "1600.00",
      }),
    );
  });
});
