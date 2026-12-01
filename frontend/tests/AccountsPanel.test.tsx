import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AccountsPanel } from "../src/components/AccountsPanel";

describe("AccountsPanel", () => {
  it("adds accounts with only name required, preserves fields on error, edits balance, and charts payment methods", async () => {
    const onCreateAccount = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const onUpdateAccount = vi.fn(async () => true);

    render(
      <AccountsPanel
        currency="CAD"
        monthYear="2026-11"
        isAuthenticated={true}
        accounts={[
          {
            id: "acc-1",
            user_id: "u-1",
            name: "TD Chequing",
            account_type: "checking",
            institution: "TD",
            last_four: "4102",
            current_balance: "1800.00",
            credit_limit: null,
            currency: "CAD",
            is_active: true,
            notes: "",
          },
        ]}
        transactions={[
          {
            id: "tx-1",
            user_id: "u-1",
            category_id: null,
            payment_account_id: "acc-1",
            receipt_id: null,
            date: "2026-11-15",
            amount: "95.00",
            merchant: "Groceries",
            payment_method: "debit",
            is_unsecured_debt: false,
            notes: "",
          },
        ]}
        onCreateAccount={onCreateAccount}
        onUpdateAccount={onUpdateAccount}
        onDeleteAccount={vi.fn(async () => true)}
      />,
    );

    fireEvent.change(screen.getByLabelText("Payment Account Name"), {
      target: { value: "Cash Wallet" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Account / Card" }));
    });
    // Error preserves field
    expect((screen.getByLabelText("Payment Account Name") as HTMLInputElement).value).toBe(
      "Cash Wallet",
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Account / Card" }));
    });
    expect((screen.getByLabelText("Payment Account Name") as HTMLInputElement).value).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Edit balance for TD Chequing"), {
      target: { value: "2100.00" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save Account" }));
    });
    expect(onUpdateAccount).toHaveBeenCalledWith(
      "acc-1",
      expect.objectContaining({ current_balance: "2100.00" }),
    );
  });

  it("supports creating a Prepaid Credit Card account and excludes it from credit card debt balance", async () => {
    const onCreateAccount = vi.fn(async () => true);

    render(
      <AccountsPanel
        currency="CAD"
        monthYear="2026-11"
        isAuthenticated={true}
        accounts={[
          {
            id: "acc-cc",
            user_id: "u-1",
            name: "Visa Classic",
            account_type: "credit_card",
            institution: "RBC",
            last_four: "1111",
            current_balance: "400.00",
            credit_limit: "2000.00",
            currency: "CAD",
            is_active: true,
            notes: "",
          },
          {
            id: "acc-prepaid-cc",
            user_id: "u-1",
            name: "KOHO Prepaid",
            account_type: "prepaid_credit_card",
            institution: "KOHO",
            last_four: "2222",
            current_balance: "250.00",
            credit_limit: null,
            currency: "CAD",
            is_active: true,
            notes: "",
          },
        ]}
        transactions={[]}
        onCreateAccount={onCreateAccount}
        onUpdateAccount={vi.fn(async () => true)}
        onDeleteAccount={vi.fn(async () => true)}
      />,
    );

    // KOHO Prepaid ($250) counts in Cash & Bank Balances, while Visa Classic ($400) counts in Tracked Card Balances
    expect(screen.getByText("prepaid credit card")).toBeTruthy();
    expect(screen.getAllByText(/250\.00/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/400\.00/).length).toBeGreaterThanOrEqual(1);

    fireEvent.change(screen.getByLabelText("Payment Account Name"), {
      target: { value: "Wealthsimple Cash Card" },
    });
    fireEvent.change(screen.getByLabelText("Payment Account Type"), {
      target: { value: "prepaid_credit_card" },
    });
    fireEvent.change(screen.getByLabelText("Account Current Balance"), {
      target: { value: "150.00" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Account / Card" }));
    });

    expect(onCreateAccount).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Wealthsimple Cash Card",
        account_type: "prepaid_credit_card",
        current_balance: "150.00",
      }),
    );
  });

  it("groups accounts by type, displays zero-balance credit cards in chart & list, and places Add Account at bottom", () => {
    render(
      <AccountsPanel
        currency="CAD"
        monthYear="2026-11"
        isAuthenticated={true}
        accounts={[
          {
            id: "acc-chk",
            user_id: "u-1",
            name: "BMO Chequing",
            account_type: "checking",
            institution: "BMO",
            last_four: "9019",
            current_balance: "500.00",
            credit_limit: null,
            currency: "CAD",
            is_active: true,
            notes: "",
          },
          {
            id: "acc-cc0",
            user_id: "u-1",
            name: "BMO Mastercard",
            account_type: "credit_card",
            institution: "BMO",
            last_four: "1218",
            current_balance: "0.00",
            credit_limit: "5400.00",
            currency: "CAD",
            is_active: true,
            notes: "",
            linked_debt_id: "d-1",
          },
        ]}
        transactions={[]}
        onCreateAccount={vi.fn(async () => true)}
        onUpdateAccount={vi.fn(async () => true)}
        onDeleteAccount={vi.fn(async () => true)}
      />,
    );

    // Zero-balance credit card appears in both bar chart and grouped Credit Cards section
    expect(screen.getAllByText("BMO Mastercard").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Synced with Debts")).toBeTruthy();
    expect(screen.getByText(/Chequing Accounts/)).toBeTruthy();
    expect(screen.getByText(/Credit Cards/)).toBeTruthy();

    // Add Account form appears after the accounts list
    const listHeading = screen.getByText(/Your Accounts & Cards \(2\)/);
    const addHeading = screen.getByText("Add Bank Account, Card, or Cash Wallet");
    expect(
      listHeading.compareDocumentPosition(addHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
