import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DebtsPanel } from "../src/components/DebtsPanel";

describe("DebtsPanel", () => {
  it("allows planned payment below minimum, preserves inputs on error, edits debts, and records payments", async () => {
    const onCreateDebt = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const onUpdateDebt = vi.fn(async () => true);
    const onRecordPayment = vi.fn(async () => true);
    const onAddInterest = vi.fn(async () => true);

    render(
      <DebtsPanel
        currency="USD"
        monthYear="2026-11"
        isAuthenticated={true}
        debts={[
          {
            id: "d-1",
            user_id: "u-1",
            creditor_name: "Visa Card",
            debt_type: "credit_card",
            balance: "1500.00",
            apr: "22.00",
            min_payment: "50.00",
            planned_payment: "25.00",
            target_payoff_date: null,
            status: "active",
          },
        ]}
        amortization={null}
        recentPayments={[]}
        onCreateDebt={onCreateDebt}
        onUpdateDebt={onUpdateDebt}
        onRecordPayment={onRecordPayment}
        onAddInterest={onAddInterest}
        onDeleteDebt={vi.fn(async () => true)}
      />,
    );

    fireEvent.change(screen.getByLabelText("Debt Creditor Name"), {
      target: { value: "Store Card" },
    });
    fireEvent.change(screen.getByLabelText("Debt Current Balance"), {
      target: { value: "600" },
    });
    fireEvent.change(screen.getByLabelText("Debt Account Minimum Payment"), {
      target: { value: "40" },
    });
    fireEvent.change(screen.getByLabelText("Debt Account Planned Payment"), {
      target: { value: "20" },
    });

    // Shows warning when planned < min
    expect(screen.getByText(/planned payment is below the minimum/i)).toBeTruthy();

    // First submit fails -> inputs must NOT be cleared
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Debt Account" }));
    });
    expect((screen.getByLabelText("Debt Creditor Name") as HTMLInputElement).value).toBe(
      "Store Card",
    );

    // Second submit succeeds -> inputs clear
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Debt Account" }));
    });
    expect((screen.getByLabelText("Debt Creditor Name") as HTMLInputElement).value).toBe("");

    // Edit existing debt
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Edit balance for Visa Card"), {
      target: { value: "1400.00" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    });
    expect(onUpdateDebt).toHaveBeenCalledWith(
      "d-1",
      expect.objectContaining({ balance: "1400.00" }),
    );

    // Record payment
    fireEvent.change(screen.getByLabelText("Payment amount for Visa Card"), {
      target: { value: "200" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record Payment" }));
    });
    expect(onRecordPayment).toHaveBeenCalledWith(
      "d-1",
      expect.objectContaining({ amount: "200" }),
    );

    // Add interest (auto-computed when blank or explicit amount)
    fireEvent.change(screen.getByLabelText("Interest amount for Visa Card"), {
      target: { value: "27.50" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Interest" }));
    });
    expect(onAddInterest).toHaveBeenCalledWith(
      "d-1",
      expect.objectContaining({ amount: "27.50" }),
    );
  });

  it("supports logging, editing, deleting, and charting credit scores", async () => {
    const onCreateCreditScore = vi.fn(async () => true);
    const onUpdateCreditScore = vi.fn(async () => true);
    const onDeleteCreditScore = vi.fn(async () => true);

    render(
      <DebtsPanel
        currency="CAD"
        monthYear="2026-05"
        isAuthenticated={true}
        debts={[]}
        amortization={null}
        recentPayments={[]}
        creditScores={[
          {
            id: "cs-2",
            user_id: "u-1",
            recorded_date: "2026-05-01",
            score: 695,
            bureau: "equifax",
            notes: "Paid down Visa",
          },
          {
            id: "cs-1",
            user_id: "u-1",
            recorded_date: "2026-04-01",
            score: 670,
            bureau: "equifax",
            notes: "Starting score",
          },
        ]}
        onCreateDebt={vi.fn(async () => true)}
        onUpdateDebt={vi.fn(async () => true)}
        onRecordPayment={vi.fn(async () => true)}
        onAddInterest={vi.fn(async () => true)}
        onDeleteDebt={vi.fn(async () => true)}
        onCreateCreditScore={onCreateCreditScore}
        onUpdateCreditScore={onUpdateCreditScore}
        onDeleteCreditScore={onDeleteCreditScore}
      />,
    );

    // Displays latest score, band, and positive delta (+25 pts)
    expect(screen.getAllByText(/695/).length).toBeGreaterThan(0);
    expect(screen.getByText(/\+25 pts/)).toBeTruthy();

    // Add a new credit score entry
    fireEvent.change(screen.getByLabelText("Credit Score Value"), { target: { value: "712" } });
    fireEvent.change(screen.getByLabelText("Credit Bureau"), { target: { value: "transunion" } });
    fireEvent.change(screen.getByLabelText("Credit Score Date"), {
      target: { value: "2026-05-15" },
    });
    fireEvent.change(screen.getByLabelText("Credit Score Notes"), {
      target: { value: "Zero new debt" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Log Credit Score" }));
    });
    expect(onCreateCreditScore).toHaveBeenCalledWith({
      recorded_date: "2026-05-15",
      score: 712,
      bureau: "transunion",
      notes: "Zero new debt",
    });

    // Edit existing credit score inline
    const editButtons = screen.getAllByRole("button", { name: "Edit" });
    fireEvent.click(editButtons[0]!);
    fireEvent.change(screen.getByLabelText("Edit credit score value"), {
      target: { value: "702" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save Score" }));
    });
    expect(onUpdateCreditScore).toHaveBeenCalledWith(
      "cs-2",
      expect.objectContaining({ score: 702 }),
    );

    // Delete credit score
    const deleteButtons = screen.getAllByRole("button", { name: "Delete" });
    await act(async () => {
      fireEvent.click(deleteButtons[0]!);
    });
    expect(onDeleteCreditScore).toHaveBeenCalledWith("cs-2");
  });

  it("renders Debt Transaction History KPIs with theme-aware subtle cards matching Overview tracker", () => {
    render(
      <DebtsPanel
        currency="USD"
        monthYear="2026-11"
        isAuthenticated={true}
        debts={[
          {
            id: "d-1",
            user_id: "u-1",
            creditor_name: "Visa Card",
            debt_type: "credit_card",
            balance: "1500.00",
            apr: "22.00",
            min_payment: "50.00",
            planned_payment: "100.00",
            target_payoff_date: null,
            status: "active",
          },
        ]}
        amortization={null}
        recentPayments={[]}
        debtTransactions={[
          {
            id: "tx-pay",
            user_id: "u-1",
            category_id: null,
            debt_id: "d-1",
            receipt_id: null,
            date: "2026-11-10",
            amount: "200.00",
            merchant: "Visa Payment",
            transaction_kind: "debt_payment",
            is_unsecured_debt: false,
            notes: "",
          },
          {
            id: "tx-chg",
            user_id: "u-1",
            category_id: null,
            debt_id: "d-1",
            receipt_id: null,
            date: "2026-11-08",
            amount: "75.50",
            merchant: "Grocery Store",
            transaction_kind: "expense",
            is_unsecured_debt: true,
            notes: "",
          },
          {
            id: "tx-int",
            user_id: "u-1",
            category_id: null,
            debt_id: "d-1",
            receipt_id: null,
            date: "2026-11-01",
            amount: "27.25",
            merchant: "Monthly Interest",
            transaction_kind: "debt_interest",
            is_unsecured_debt: true,
            notes: "",
          },
        ]}
        onCreateDebt={vi.fn(async () => true)}
        onUpdateDebt={vi.fn(async () => true)}
        onRecordPayment={vi.fn(async () => true)}
        onAddInterest={vi.fn(async () => true)}
        onDeleteDebt={vi.fn(async () => true)}
      />,
    );

    const paymentsCard = screen.getByTestId("debt-history-kpi-payments");
    const chargesCard = screen.getByTestId("debt-history-kpi-charges");
    const interestCard = screen.getByTestId("debt-history-kpi-interest");

    expect(paymentsCard.textContent).toContain("Payments Applied");
    expect(paymentsCard.textContent).toContain("-$200.00");
    expect(chargesCard.textContent).toContain("Outflow Charges Added");
    expect(chargesCard.textContent).toContain("+$75.50");
    expect(interestCard.textContent).toContain("Interest Added");
    expect(interestCard.textContent).toContain("+$27.25");

    for (const card of [paymentsCard, chargesCard, interestCard]) {
      expect(card.className).toContain("bg-slate-50");
      expect(card.className).toContain("border-slate-200");
      expect(card.className).toContain("border-l-4");
      expect(card.className).not.toMatch(/bg-(emerald|red|amber)-50\/70/);
    }
    expect(paymentsCard.className).toContain("border-l-emerald-500");
    expect(chargesCard.className).toContain("border-l-red-500");
    expect(interestCard.className).toContain("border-l-amber-500");
  });
});
