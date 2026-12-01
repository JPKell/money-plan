import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SpendingPlanPanel } from "../src/components/SpendingPlanPanel";

describe("SpendingPlanPanel", () => {
  it("renders inputs above categories, supports CRUD & receipts, and preserves inputs on error", async () => {
    const onCreateCategory = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const onUpdateCategory = vi.fn(async () => true);
    const onConfirmReceipt = vi.fn(async () => true);

    render(
      <SpendingPlanPanel
        currency="USD"
        monthYear="2026-11"
        isAuthenticated={true}
        plan={{
          id: "plan-1",
          user_id: "u-1",
          month_year: "2026-11",
          computed_monthly_net_income: "4000.00",
          income_override_amount: null,
          effective_monthly_income: "4000.00",
          daily_limit: "50.00",
          weekly_limit: "300.00",
          fixed_essentials_total: "1500.00",
          variable_total: "600.00",
          debt_payment_total: "400.00",
          savings_total: "500.00",
          total_planned_allocations: "3000.00",
          unallocated_surplus: "1000.00",
          categories: [
            {
              id: "cat-1",
              plan_id: "plan-1",
              user_id: "u-1",
              parent_category_id: null,
              name: "Groceries",
              type: "variable",
              planned_amount: "400.00",
              sort_order: 1,
              is_system_template: true,
              is_archived: false,
            },
          ],
        }}
        transactions={[]}
        pendingReceipt={{
          id: "rcpt-1",
          user_id: "u-1",
          file_path: "grocery.jpg",
          extraction_status: "pending_confirmation",
          confirmed_at: null,
          raw_ocr_json: {
            merchant: "Green Valley Market",
            date: "2026-11-24",
            total_amount: "64.25",
            suggested_category: "Groceries",
            confidence_score: "0.94",
          },
        }}
        onUpdatePlanSettings={vi.fn(async () => true)}
        onCreateCategory={onCreateCategory}
        onUpdateCategory={onUpdateCategory}
        onDeleteCategory={vi.fn(async () => true)}
        onCreateTransaction={vi.fn(async () => true)}
        onExtractReceipt={vi.fn(async () => true)}
        onConfirmReceipt={onConfirmReceipt}
      />,
    );

    const receiptHeading = screen.getByText("Receipt Extraction");
    const txHeading = screen.getByText(/Log Outflow \(/);
    const planLimitsHeading = screen.getByText(/Plan Limits & Categories \(2026-11\)/);
    const catHeading = screen.getByText(/Spending Plan Categories for 2026-11/);
    // Receipt Extraction sits to the left of (before) Log Expense, and both precede Plan Limits & Categories
    expect(
      receiptHeading.compareDocumentPosition(txHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      txHeading.compareDocumentPosition(planLimitsHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      planLimitsHeading.compareDocumentPosition(catHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText("New Category Name"), {
      target: { value: "Books & Literature" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Category" }));
    });
    // Failed -> stays populated
    expect((screen.getByLabelText("New Category Name") as HTMLInputElement).value).toBe(
      "Books & Literature",
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Category" }));
    });
    expect((screen.getByLabelText("New Category Name") as HTMLInputElement).value).toBe("");

    fireEvent.change(screen.getByLabelText("Planned amount for Groceries"), {
      target: { value: "450.00" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(onUpdateCategory).toHaveBeenCalledWith("cat-1", { planned_amount: "450.00" });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Confirm & Commit/ }));
    });
    expect(onConfirmReceipt).toHaveBeenCalledWith(
      "rcpt-1",
      expect.objectContaining({
        category_id: "cat-1",
        merchant: "Green Valley Market",
        amount: "64.25",
      }),
    );
  });

  it("reflects chosen transaction date month in Log Expense heading and clears stale category selection on month switch", async () => {
    const onCreateTransaction = vi.fn(async () => true);
    const aprilPlan = {
      id: "plan-apr",
      user_id: "u-1",
      month_year: "2026-04",
      computed_monthly_net_income: "4000.00",
      income_override_amount: null,
      effective_monthly_income: "4000.00",
      daily_limit: null,
      weekly_limit: null,
      fixed_essentials_total: "0.00",
      variable_total: "400.00",
      debt_payment_total: "0.00",
      savings_total: "0.00",
      total_planned_allocations: "400.00",
      unallocated_surplus: "3600.00",
      categories: [
        {
          id: "cat-apr-groc",
          plan_id: "plan-apr",
          user_id: "u-1",
          parent_category_id: null,
          name: "Groceries",
          type: "variable" as const,
          planned_amount: "400.00",
          sort_order: 1,
          is_system_template: true,
          is_archived: false,
        },
      ],
    };
    const mayPlan = {
      ...aprilPlan,
      id: "plan-may",
      month_year: "2026-05",
      categories: [
        {
          ...aprilPlan.categories[0]!,
          id: "cat-may-groc",
          plan_id: "plan-may",
        },
      ],
    };

    const { rerender } = render(
      <SpendingPlanPanel
        currency="USD"
        monthYear="2026-04"
        isAuthenticated={true}
        plan={aprilPlan}
        transactions={[]}
        pendingReceipt={null}
        onUpdatePlanSettings={vi.fn(async () => true)}
        onCreateCategory={vi.fn(async () => true)}
        onUpdateCategory={vi.fn(async () => true)}
        onDeleteCategory={vi.fn(async () => true)}
        onCreateTransaction={onCreateTransaction}
        onExtractReceipt={vi.fn(async () => true)}
        onConfirmReceipt={vi.fn(async () => true)}
      />,
    );

    // Select April's Groceries and enter a May date
    fireEvent.change(screen.getByLabelText("Transaction Category"), {
      target: { value: "cat-apr-groc" },
    });
    fireEvent.change(screen.getByLabelText("Transaction Date"), {
      target: { value: "2026-05-10" },
    });
    expect(screen.getByText("Log Outflow (2026-05)")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Transaction Amount"), {
      target: { value: "55.00" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record Transaction" }));
    });
    expect(onCreateTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        category_id: "cat-apr-groc",
        date: "2026-05-10",
        amount: "55.00",
      }),
    );

    // Switch top calendar to May -> stale April category ID should not linger
    rerender(
      <SpendingPlanPanel
        currency="USD"
        monthYear="2026-05"
        isAuthenticated={true}
        plan={mayPlan}
        transactions={[]}
        pendingReceipt={null}
        onUpdatePlanSettings={vi.fn(async () => true)}
        onCreateCategory={vi.fn(async () => true)}
        onUpdateCategory={vi.fn(async () => true)}
        onDeleteCategory={vi.fn(async () => true)}
        onCreateTransaction={onCreateTransaction}
        onExtractReceipt={vi.fn(async () => true)}
        onConfirmReceipt={vi.fn(async () => true)}
      />,
    );
    expect((screen.getByLabelText("Transaction Category") as HTMLSelectElement).value).toBe("");
  });

  it("supports inline edit/delete of transactions, full category edit, and restoring inactive categories", async () => {
    const onUpdateTransaction = vi.fn(async () => true);
    const onDeleteTransaction = vi.fn(async () => true);
    const onUpdateCategory = vi.fn(async () => true);
    const onDeleteCategory = vi.fn(async () => true);

    render(
      <SpendingPlanPanel
        currency="USD"
        monthYear="2026-05"
        isAuthenticated={true}
        plan={{
          id: "plan-may",
          user_id: "u-1",
          month_year: "2026-05",
          computed_monthly_net_income: "4000.00",
          income_override_amount: null,
          effective_monthly_income: "4000.00",
          daily_limit: null,
          weekly_limit: null,
          fixed_essentials_total: "0.00",
          variable_total: "300.00",
          debt_payment_total: "0.00",
          savings_total: "0.00",
          total_planned_allocations: "300.00",
          unallocated_surplus: "3700.00",
          categories: [
            {
              id: "cat-1",
              plan_id: "plan-may",
              user_id: "u-1",
              parent_category_id: null,
              name: "Groceries",
              type: "variable",
              planned_amount: "300.00",
              sort_order: 1,
              is_system_template: true,
              is_archived: false,
            },
          ],
          archived_categories: [
            {
              id: "cat-arch",
              plan_id: "plan-may",
              user_id: "u-1",
              parent_category_id: null,
              name: "Old Hobby",
              type: "variable",
              planned_amount: "0.00",
              sort_order: 100,
              is_system_template: false,
              is_archived: true,
            },
          ],
        }}
        transactions={[
          {
            id: "tx-1",
            user_id: "u-1",
            category_id: "cat-1",
            category_name: "Groceries",
            receipt_id: null,
            date: "2026-05-10",
            amount: "45.00",
            merchant: "Corner Market",
            payment_method: "debit",
            is_unsecured_debt: false,
            notes: "",
          },
        ]}
        pendingReceipt={null}
        onUpdatePlanSettings={vi.fn(async () => true)}
        onCreateCategory={vi.fn(async () => true)}
        onUpdateCategory={onUpdateCategory}
        onDeleteCategory={onDeleteCategory}
        onCreateTransaction={vi.fn(async () => true)}
        onUpdateTransaction={onUpdateTransaction}
        onDeleteTransaction={onDeleteTransaction}
        onExtractReceipt={vi.fn(async () => true)}
        onConfirmReceipt={vi.fn(async () => true)}
      />,
    );

    // Verify Transactions appears below Log Expense and above Category Spending Table & Plan Limits
    const logHeading = screen.getByText(/Log Outflow \(/);
    const txListHeading = screen.getByText(/Transactions in 2026-05/);
    const matrixHeading = screen.getByText(/Category Spending \(/);
    const limitsHeading = screen.getByText(/Plan Limits & Categories/);
    expect(
      logHeading.compareDocumentPosition(txListHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      txListHeading.compareDocumentPosition(matrixHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      matrixHeading.compareDocumentPosition(limitsHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Edit transaction inline
    const editButtons = screen.getAllByRole("button", { name: "Edit" });
    fireEvent.click(editButtons[0]!);
    fireEvent.change(screen.getByLabelText("Edit merchant for Corner Market"), {
      target: { value: "Super Market" },
    });
    fireEvent.change(screen.getByLabelText("Edit amount for Corner Market"), {
      target: { value: "52.50" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save Transaction" }));
    });
    expect(onUpdateTransaction).toHaveBeenCalledWith(
      "tx-1",
      expect.objectContaining({ merchant: "Super Market", amount: "52.50" }),
    );

    // Delete transaction
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    });
    expect(onDeleteTransaction).toHaveBeenCalledWith("tx-1");

    // Edit category name & type inline
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[1]!);
    fireEvent.change(screen.getByLabelText("Edit name for Groceries"), {
      target: { value: "Food & Groceries" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save Category" }));
    });
    expect(onUpdateCategory).toHaveBeenCalledWith(
      "cat-1",
      expect.objectContaining({ name: "Food & Groceries", type: "variable" }),
    );

    // Show & restore inactive category
    fireEvent.click(screen.getByRole("button", { name: /Show Inactive Categories \(1\)/ }));
    expect(screen.getByText("Old Hobby")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    });
    expect(onUpdateCategory).toHaveBeenCalledWith("cat-arch", { is_archived: false });
  });

  it("updates the transaction category to the last category that payee used when selecting an AJAX suggestion", async () => {
    const onFetchSuggestions = vi.fn(async () => [
      { value: "Shell Gas", count: 3, hint: "Transportation" },
    ]);

    render(
      <SpendingPlanPanel
        currency="USD"
        monthYear="2026-05"
        isAuthenticated={true}
        plan={{
          id: "plan-may",
          user_id: "u-1",
          month_year: "2026-05",
          computed_monthly_net_income: "4000.00",
          income_override_amount: null,
          effective_monthly_income: "4000.00",
          daily_limit: null,
          weekly_limit: null,
          fixed_essentials_total: "0.00",
          variable_total: "500.00",
          debt_payment_total: "0.00",
          savings_total: "0.00",
          total_planned_allocations: "500.00",
          unallocated_surplus: "3500.00",
          categories: [
            {
              id: "cat-groc",
              plan_id: "plan-may",
              user_id: "u-1",
              parent_category_id: null,
              name: "Groceries",
              type: "variable",
              planned_amount: "300.00",
              sort_order: 1,
              is_system_template: true,
              is_archived: false,
            },
            {
              id: "cat-trans",
              plan_id: "plan-may",
              user_id: "u-1",
              parent_category_id: null,
              name: "Transportation",
              type: "variable",
              planned_amount: "200.00",
              sort_order: 2,
              is_system_template: true,
              is_archived: false,
            },
          ],
        }}
        transactions={[]}
        pendingReceipt={null}
        onUpdatePlanSettings={vi.fn(async () => true)}
        onCreateCategory={vi.fn(async () => true)}
        onUpdateCategory={vi.fn(async () => true)}
        onDeleteCategory={vi.fn(async () => true)}
        onCreateTransaction={vi.fn(async () => true)}
        onExtractReceipt={vi.fn(async () => true)}
        onConfirmReceipt={vi.fn(async () => true)}
        onFetchSuggestions={onFetchSuggestions}
      />,
    );

    const catSelect = screen.getByLabelText("Transaction Category") as HTMLSelectElement;
    // User already had Groceries selected
    fireEvent.change(catSelect, { target: { value: "cat-groc" } });
    expect(catSelect.value).toBe("cat-groc");

    // User focuses Merchant and selects Shell Gas (whose last category is Transportation)
    const merchantInput = screen.getByLabelText("Transaction Merchant");
    await act(async () => {
      fireEvent.focus(merchantInput);
      await Promise.resolve();
    });

    fireEvent.mouseDown(screen.getByText("Shell Gas"));
    expect(catSelect.value).toBe("cat-trans");
  });

  it("renders mobile camera capture input, Warm Up AI button, and AI Settings shortcut on Receipt Extraction", async () => {
    const onOpenSettings = vi.fn();
    const onWarmupAI = vi.fn(async () => ({
      status: "ready" as const,
      provider: "vision_llm" as const,
      model: "gpt-4o-mini",
      base_url: "https://api.openai.com/v1",
      latency_ms: 1450,
      message: "Model gpt-4o-mini is warmed up and ready (1.5s).",
    }));

    render(
      <SpendingPlanPanel
        currency="USD"
        monthYear="2026-05"
        isAuthenticated={true}
        plan={null}
        transactions={[]}
        pendingReceipt={null}
        aiSettings={{
          ai_receipt_provider: "vision_llm",
          ai_base_url: "https://api.openai.com/v1",
          ai_vision_model: "gpt-4o-mini",
          has_api_key: true,
          api_key_hint: "sk-...9999",
          server_default_provider: "mock",
          effective_provider: "vision_llm",
        }}
        onOpenSettings={onOpenSettings}
        onWarmupAI={onWarmupAI}
        onUpdatePlanSettings={vi.fn(async () => true)}
        onCreateCategory={vi.fn(async () => true)}
        onUpdateCategory={vi.fn(async () => true)}
        onDeleteCategory={vi.fn(async () => true)}
        onCreateTransaction={vi.fn(async () => true)}
        onExtractReceipt={vi.fn(async () => true)}
        onConfirmReceipt={vi.fn(async () => true)}
      />,
    );

    const cameraInput = screen.getByLabelText("Take Receipt Photo") as HTMLInputElement;
    expect(cameraInput.getAttribute("accept")).toBe("image/*");
    expect(cameraInput.getAttribute("capture")).toBe("environment");

    expect(screen.getByText(/Vision AI · gpt-4o-mini/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "AI Settings" }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Warm Up AI" }));
      await Promise.resolve();
    });
    expect(onWarmupAI).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Model gpt-4o-mini is warmed up and ready/)).toBeTruthy();
  });

  it("warns and requires confirmation for duplicate merchant + date + amount entries on Log Expense and Confirm Receipt", async () => {
    const onCreateTransaction = vi.fn(async () => true);
    const onConfirmReceipt = vi.fn(async () => true);
    const existingTx = {
      id: "tx-existing-1",
      user_id: "u-1",
      category_id: "cat-1",
      category_name: "Groceries",
      receipt_id: null,
      payment_account_id: null,
      date: "2026-05-15",
      amount: "42.50",
      merchant: "Trader Joe's",
      payment_method: "debit" as const,
      is_unsecured_debt: false,
      notes: "",
    };

    render(
      <SpendingPlanPanel
        currency="USD"
        monthYear="2026-05"
        isAuthenticated={true}
        plan={null}
        transactions={[existingTx]}
        pendingReceipt={{
          id: "rcpt-dup",
          user_id: "u-1",
          file_path: "tj.jpg",
          extraction_status: "pending_confirmation",
          confirmed_at: null,
          raw_ocr_json: {
            merchant: "TRADER JOE'S",
            date: "2026-05-15",
            total_amount: "42.50",
            suggested_category: "Groceries",
          },
        }}
        onUpdatePlanSettings={vi.fn(async () => true)}
        onCreateCategory={vi.fn(async () => true)}
        onUpdateCategory={vi.fn(async () => true)}
        onDeleteCategory={vi.fn(async () => true)}
        onCreateTransaction={onCreateTransaction}
        onExtractReceipt={vi.fn(async () => true)}
        onConfirmReceipt={onConfirmReceipt}
      />,
    );

    // 1. Log Expense duplicate check (case-insensitive & trimmed merchant, same date & amount)
    fireEvent.change(screen.getByLabelText("Transaction Merchant"), {
      target: { value: "  trader joe's " },
    });
    fireEvent.change(screen.getByLabelText("Transaction Date"), {
      target: { value: "2026-05-15" },
    });
    fireEvent.change(screen.getByLabelText("Transaction Amount"), {
      target: { value: "42.5" },
    });

    // Live warning appears immediately
    expect(screen.getAllByText(/Possible duplicate entry detected/i).length).toBeGreaterThanOrEqual(
      1,
    );

    // First submit pauses instead of calling onCreateTransaction
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record Transaction" }));
    });
    expect(onCreateTransaction).not.toHaveBeenCalled();

    // Clicking "Save Anyway (Allow Duplicate)" proceeds
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Save Anyway/i }));
    });
    expect(onCreateTransaction).toHaveBeenCalledTimes(1);

    // 2. Confirm Receipt duplicate check
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Confirm & Commit/i }));
    });
    expect(onConfirmReceipt).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Confirm Anyway/i }));
    });
    expect(onConfirmReceipt).toHaveBeenCalledTimes(1);
  });

  it("defaults unsecured debt to checked for any credit card and unchecked for prepaid credit card across spend inputs", async () => {
    const onCreateTransaction = vi.fn(async () => true);
    const onConfirmReceipt = vi.fn(async () => true);
    const onUpdateTransaction = vi.fn(async () => true);

    render(
      <SpendingPlanPanel
        currency="CAD"
        monthYear="2026-05"
        isAuthenticated={true}
        plan={null}
        accounts={[
          {
            id: "acc-visa",
            user_id: "u-1",
            name: "Visa Infinite",
            account_type: "credit_card",
            institution: "RBC",
            last_four: "4242",
            current_balance: "300.00",
            credit_limit: "5000.00",
            currency: "CAD",
            is_active: true,
            notes: "",
          },
          {
            id: "acc-prepaid-cc",
            user_id: "u-1",
            name: "KOHO Prepaid Mastercard",
            account_type: "prepaid_credit_card",
            institution: "KOHO",
            last_four: "8888",
            current_balance: "200.00",
            credit_limit: null,
            currency: "CAD",
            is_active: true,
            notes: "",
          },
        ]}
        transactions={[
          {
            id: "tx-edit-1",
            user_id: "u-1",
            category_id: null,
            payment_account_id: null,
            receipt_id: null,
            date: "2026-05-10",
            amount: "20.00",
            merchant: "Cafe",
            payment_method: "debit",
            is_unsecured_debt: false,
            notes: "",
          },
        ]}
        pendingReceipt={{
          id: "rcpt-cc",
          user_id: "u-1",
          file_path: "shop.jpg",
          extraction_status: "pending_confirmation",
          confirmed_at: null,
          raw_ocr_json: {
            merchant: "Hardware Store",
            date: "2026-05-12",
            total_amount: "80.00",
            suggested_category: "Household",
          },
        }}
        onUpdatePlanSettings={vi.fn(async () => true)}
        onCreateCategory={vi.fn(async () => true)}
        onUpdateCategory={vi.fn(async () => true)}
        onDeleteCategory={vi.fn(async () => true)}
        onCreateTransaction={onCreateTransaction}
        onUpdateTransaction={onUpdateTransaction}
        onExtractReceipt={vi.fn(async () => true)}
        onConfirmReceipt={onConfirmReceipt}
      />,
    );

    // --- 1. Log Expense form ---
    const txMethod = screen.getByLabelText("Transaction Payment Method") as HTMLSelectElement;
    const txAccount = screen.getByLabelText("Transaction Account") as HTMLSelectElement;
    const txUnsecured = screen.getByLabelText(
      "Incurred as new unsecured debt",
    ) as HTMLInputElement;

    // Default debit -> unchecked
    expect(txUnsecured.checked).toBe(false);

    // Selecting Credit Card method -> checked by default
    fireEvent.change(txMethod, { target: { value: "credit_card" } });
    expect(txUnsecured.checked).toBe(true);

    // Switching to Prepaid Credit Card method -> unchecked by default
    fireEvent.change(txMethod, { target: { value: "prepaid_credit_card" } });
    expect(txUnsecured.checked).toBe(false);

    // Selecting a saved Credit Card account -> sets method to credit_card and checks unsecured debt
    fireEvent.change(txAccount, { target: { value: "acc-visa" } });
    expect(txMethod.value).toBe("credit_card");
    expect(txUnsecured.checked).toBe(true);

    // Submitting a credit card expense sends is_unsecured_debt: true and keeps checkbox checked while credit card stays selected
    fireEvent.change(screen.getByLabelText("Transaction Amount"), {
      target: { value: "45.00" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record Transaction" }));
    });
    expect(onCreateTransaction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payment_method: "credit_card",
        payment_account_id: "acc-visa",
        is_unsecured_debt: true,
      }),
    );
    expect(txUnsecured.checked).toBe(true);

    // Selecting a saved Prepaid Credit Card account -> sets method to prepaid_credit_card and unchecks unsecured debt
    fireEvent.change(txAccount, { target: { value: "acc-prepaid-cc" } });
    expect(txMethod.value).toBe("prepaid_credit_card");
    expect(txUnsecured.checked).toBe(false);

    fireEvent.change(screen.getByLabelText("Transaction Amount"), {
      target: { value: "30.00" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record Transaction" }));
    });
    expect(onCreateTransaction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payment_method: "prepaid_credit_card",
        payment_account_id: "acc-prepaid-cc",
        is_unsecured_debt: false,
      }),
    );
    expect(txUnsecured.checked).toBe(false);

    // --- 2. Confirm Receipt form ---
    const rcptMethod = screen.getByLabelText("Confirm Receipt Payment Method") as HTMLSelectElement;
    const rcptAccount = screen.getByLabelText("Confirm Receipt Account") as HTMLSelectElement;
    const rcptUnsecured = screen.getByLabelText("Mark as unsecured debt") as HTMLInputElement;

    expect(rcptUnsecured.checked).toBe(false);

    fireEvent.change(rcptAccount, { target: { value: "acc-visa" } });
    expect(rcptMethod.value).toBe("credit_card");
    expect(rcptUnsecured.checked).toBe(true);

    fireEvent.change(rcptAccount, { target: { value: "acc-prepaid-cc" } });
    expect(rcptMethod.value).toBe("prepaid_credit_card");
    expect(rcptUnsecured.checked).toBe(false);

    fireEvent.change(rcptMethod, { target: { value: "credit_card" } });
    expect(rcptUnsecured.checked).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Confirm & Commit/i }));
    });
    expect(onConfirmReceipt).toHaveBeenLastCalledWith(
      "rcpt-cc",
      expect.objectContaining({
        payment_method: "credit_card",
        is_unsecured_debt: true,
      }),
    );

    // --- 3. Inline Edit Transaction form ---
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const editMethod = screen.getByLabelText("Edit payment method for Cafe") as HTMLSelectElement;
    const editAccount = screen.getByLabelText("Edit account for Cafe") as HTMLSelectElement;
    const editUnsecured = screen.getByLabelText("Unsecured debt") as HTMLInputElement;

    expect(editUnsecured.checked).toBe(false);

    fireEvent.change(editAccount, { target: { value: "acc-visa" } });
    expect(editMethod.value).toBe("credit_card");
    expect(editUnsecured.checked).toBe(true);

    fireEvent.change(editAccount, { target: { value: "acc-prepaid-cc" } });
    expect(editMethod.value).toBe("prepaid_credit_card");
    expect(editUnsecured.checked).toBe(false);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save Transaction" }));
    });
    expect(onUpdateTransaction).toHaveBeenLastCalledWith(
      "tx-edit-1",
      expect.objectContaining({
        payment_method: "prepaid_credit_card",
        payment_account_id: "acc-prepaid-cc",
        is_unsecured_debt: false,
      }),
    );
  });

  it("filters the transaction list by merchant/notes, category, payment type, account, and debt status", () => {
    render(
      <SpendingPlanPanel
        currency="CAD"
        monthYear="2026-05"
        isAuthenticated={true}
        plan={{
          id: "plan-may",
          user_id: "u-1",
          month_year: "2026-05",
          computed_monthly_net_income: "4000.00",
          income_override_amount: null,
          effective_monthly_income: "4000.00",
          daily_limit: null,
          weekly_limit: null,
          fixed_essentials_total: "0.00",
          variable_total: "500.00",
          debt_payment_total: "0.00",
          savings_total: "0.00",
          total_planned_allocations: "500.00",
          unallocated_surplus: "3500.00",
          categories: [
            {
              id: "cat-groc",
              plan_id: "plan-may",
              user_id: "u-1",
              parent_category_id: null,
              name: "Groceries",
              type: "variable",
              planned_amount: "300.00",
              sort_order: 1,
              is_system_template: true,
              is_archived: false,
            },
            {
              id: "cat-trans",
              plan_id: "plan-may",
              user_id: "u-1",
              parent_category_id: null,
              name: "Transportation",
              type: "variable",
              planned_amount: "200.00",
              sort_order: 2,
              is_system_template: true,
              is_archived: false,
            },
          ],
        }}
        accounts={[
          {
            id: "acc-visa",
            user_id: "u-1",
            name: "Visa Infinite",
            account_type: "credit_card",
            institution: "RBC",
            last_four: "4242",
            current_balance: "300.00",
            credit_limit: "5000.00",
            currency: "CAD",
            is_active: true,
            notes: "",
          },
          {
            id: "acc-prepaid",
            user_id: "u-1",
            name: "KOHO Prepaid",
            account_type: "prepaid_credit_card",
            institution: "KOHO",
            last_four: "8888",
            current_balance: "200.00",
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
            category_id: "cat-groc",
            category_name: "Groceries",
            payment_account_id: "acc-visa",
            receipt_id: null,
            date: "2026-05-05",
            amount: "120.00",
            merchant: "Costco Wholesale",
            payment_method: "credit_card",
            is_unsecured_debt: true,
            notes: "Weekly bulk run",
          },
          {
            id: "tx-2",
            user_id: "u-1",
            category_id: "cat-trans",
            category_name: "Transportation",
            payment_account_id: "acc-prepaid",
            receipt_id: null,
            date: "2026-05-06",
            amount: "55.00",
            merchant: "Shell Gas",
            payment_method: "prepaid_credit_card",
            is_unsecured_debt: false,
            notes: "Highway fuel",
          },
          {
            id: "tx-3",
            user_id: "u-1",
            category_id: null,
            category_name: null,
            payment_account_id: null,
            receipt_id: null,
            date: "2026-05-07",
            amount: "18.50",
            merchant: "Corner Cafe",
            payment_method: "cash",
            is_unsecured_debt: false,
            notes: "Morning coffee",
          },
        ]}
        pendingReceipt={null}
        onUpdatePlanSettings={vi.fn(async () => true)}
        onCreateCategory={vi.fn(async () => true)}
        onUpdateCategory={vi.fn(async () => true)}
        onDeleteCategory={vi.fn(async () => true)}
        onCreateTransaction={vi.fn(async () => true)}
        onExtractReceipt={vi.fn(async () => true)}
        onConfirmReceipt={vi.fn(async () => true)}
      />,
    );

    const searchInput = screen.getByLabelText("Filter transactions by merchant or notes");
    const catFilter = screen.getByLabelText("Filter transactions by category");
    const methodFilter = screen.getByLabelText("Filter transactions by payment type");
    const accountFilter = screen.getByLabelText("Filter transactions by account");
    const debtFilter = screen.getByLabelText("Filter transactions by debt status");

    // All 3 visible initially
    expect(screen.getByText("Costco Wholesale")).toBeTruthy();
    expect(screen.getByText("Shell Gas")).toBeTruthy();
    expect(screen.getByText("Corner Cafe")).toBeTruthy();

    // 1. Filter by merchant / notes substring
    fireEvent.change(searchInput, { target: { value: "shell" } });
    expect(screen.queryByText("Costco Wholesale")).toBeNull();
    expect(screen.getByText("Shell Gas")).toBeTruthy();
    expect(screen.queryByText("Corner Cafe")).toBeNull();
    expect(screen.getByText(/Transactions in 2026-05 \(1 of 3\)/)).toBeTruthy();

    // Matches notes too
    fireEvent.change(searchInput, { target: { value: "coffee" } });
    expect(screen.getByText("Corner Cafe")).toBeTruthy();
    expect(screen.queryByText("Shell Gas")).toBeNull();

    // Clear filters
    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));
    expect(screen.getByText("Costco Wholesale")).toBeTruthy();
    expect(screen.getByText("Shell Gas")).toBeTruthy();
    expect(screen.getByText("Corner Cafe")).toBeTruthy();

    // 2. Filter by category (and Uncategorized)
    fireEvent.change(catFilter, { target: { value: "Groceries" } });
    expect(screen.getByText("Costco Wholesale")).toBeTruthy();
    expect(screen.queryByText("Shell Gas")).toBeNull();
    expect(screen.queryByText("Corner Cafe")).toBeNull();

    fireEvent.change(catFilter, { target: { value: "__uncategorized__" } });
    expect(screen.getByText("Corner Cafe")).toBeTruthy();
    expect(screen.queryByText("Costco Wholesale")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));

    // 3. Filter by payment type
    fireEvent.change(methodFilter, { target: { value: "prepaid_credit_card" } });
    expect(screen.getByText("Shell Gas")).toBeTruthy();
    expect(screen.queryByText("Costco Wholesale")).toBeNull();
    expect(screen.queryByText("Corner Cafe")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));

    // 4. Filter by account
    fireEvent.change(accountFilter, { target: { value: "acc-visa" } });
    expect(screen.getByText("Costco Wholesale")).toBeTruthy();
    expect(screen.queryByText("Shell Gas")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Clear Filters" }));

    // 5. Filter by unsecured debt status
    fireEvent.change(debtFilter, { target: { value: "unsecured" } });
    expect(screen.getByText("Costco Wholesale")).toBeTruthy();
    expect(screen.queryByText("Shell Gas")).toBeNull();
    expect(screen.queryByText("Corner Cafe")).toBeNull();

    // Empty match shows friendly message
    fireEvent.change(methodFilter, { target: { value: "cash" } });
    expect(screen.getByText(/No transactions match the current filters/i)).toBeTruthy();
  });
});
