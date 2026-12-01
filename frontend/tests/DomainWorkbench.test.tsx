import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ALERT_DISMISS_MS,
  AUTH_TOKEN_STORAGE_KEY,
  DomainWorkbench,
} from "../src/components/DomainWorkbench";

function createDashboardFetchMock() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      });

    if (url.endsWith("/api/auth/login")) {
      return json({
        access_token: "tok-123",
        token_type: "bearer",
        user: {
          id: "u-1",
          email: "member@example.com",
          display_name: "Casey",
          role: "member",
          currency: "USD",
          timezone: "UTC",
          created_at: "2026-11-01T00:00:00Z",
        },
      });
    }
    if (url.endsWith("/api/auth/me")) {
      return json({
        id: "u-1",
        email: "member@example.com",
        display_name: "Casey",
        role: "member",
        currency: "USD",
        timezone: "UTC",
        created_at: "2026-11-01T00:00:00Z",
      });
    }
    if (url.includes("/api/income/cash-flow")) {
      return json({
        month_year: "2026-11",
        normalized_monthly_net_income: "4200.00",
        actual_monthly_income: "4200.00",
        total_monthly_expenses: "3100.00",
        net_monthly_cash_flow: "1100.00",
        effective_hourly_take_home_rate: null,
        streams: [],
      });
    }
    if (url.includes("/api/income/sources")) return json([]);
    if (url.includes("/api/income/paychecks")) return json([]);
    if (url.includes("/api/income/gig-jobs")) return json([]);
    if (url.includes("/api/spending-plan/plans")) {
      return json({
        id: "plan-1",
        user_id: "u-1",
        month_year: "2026-11",
        computed_monthly_net_income: "4200.00",
        income_override_amount: null,
        effective_monthly_income: "4200.00",
        daily_limit: null,
        weekly_limit: null,
        fixed_essentials_total: "2000.00",
        variable_total: "800.00",
        debt_payment_total: "300.00",
        savings_total: "500.00",
        total_planned_allocations: "3600.00",
        unallocated_surplus: "600.00",
        categories: [],
      });
    }
    if (url.includes("/api/spending-plan/transactions")) return json([]);
    if (url.includes("/api/accounts")) return json([]);
    if (url.includes("/api/pressure-relief/debts")) return json([]);
    if (url.includes("/api/pressure-relief/solvency")) {
      return json({
        month_year: "2026-11",
        monthly_net_income: "4200.00",
        fixed_essentials: "2000.00",
        total_debt_balance: "0.00",
        total_min_debt_payments: "0.00",
        total_planned_debt_payments: "0.00",
        net_monthly_margin: "2200.00",
        debt_to_income_ratio: "0.00",
      });
    }
    if (url.includes("/api/wealth/net-worth")) {
      return json({
        total_savings: "2000.00",
        total_investments: "5000.00",
        total_assets: "7000.00",
        total_unsecured_debt: "1500.00",
        net_worth: "5500.00",
      });
    }
    if (url.includes("/api/wealth/savings-goals")) return json([]);
    if (url.includes("/api/wealth/investments/forecast")) {
      return json({
        years: 10,
        starting_value: "0.00",
        total_monthly_contribution: "0.00",
        ending_value: "0.00",
        total_principal_contributed: "0.00",
        total_compounded_returns: "0.00",
        timeline: [],
        allocation_by_asset_class: [],
      });
    }
    if (url.includes("/api/wealth/investments")) return json([]);
    if (url.includes("/api/recovery/streaks")) {
      return json({
        timezone: "UTC",
        today_local: "2026-11-24",
        current_streak_days: 14,
        longest_streak_days: 30,
        checked_in_today: true,
        month_summary: {
          month_year: "2026-11",
          abstinent_days: 24,
          lapse_days: 0,
          checked_in_days: 24,
          days_in_month: 30,
        },
      });
    }
    if (url.includes("/api/recovery/triggers/summary")) {
      return json({
        window_days: 30,
        total_triggers: 0,
        spent_count: 0,
        urge_to_spend_conversion_rate: "0.00",
        average_urge_intensity: "0.00",
        top_emotions: [],
      });
    }
    if (url.includes("/api/recovery/triggers")) return json([]);
    if (url.includes("/api/sponsor/links")) return json([]);
    if (url.includes("/api/notepad")) {
      return json({
        id: "pad-1",
        user_id: "u-1",
        content: "",
        created_at: "2026-11-25T00:00:00Z",
        updated_at: "2026-11-25T00:00:00Z",
      });
    }
    return json({});
  });
}

describe("DomainWorkbench", () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-mode");
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("switches themes and dark mode, hides auth popup until opened, and navigates all tabs including Debts", () => {
    render(<DomainWorkbench apiBaseUrl="http://localhost:8000" />);

    expect(screen.getByText("Money Plan")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();

    // Theme + Dark mode toggles
    fireEvent.change(screen.getByLabelText("Color Theme"), { target: { value: "forest" } });
    expect(document.documentElement.getAttribute("data-theme")).toBe("forest");
    fireEvent.click(screen.getByLabelText("Switch to dark mode"));
    expect(document.documentElement.getAttribute("data-mode")).toBe("dark");

    fireEvent.click(screen.getByRole("button", { name: "Debts" }));
    expect(screen.getByText("Add Debt, Credit Card, or Payment Plan")).toBeTruthy();
    // Top KPI cards are hidden on Debts tab
    expect(document.querySelector('[data-component="overview-cards"]')).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Sponsor" }));
    expect(screen.getByText("Create Sponsor Invite (As Sponsee)")).toBeTruthy();
    // Top KPI cards are shown on Sponsor tab
    expect(document.querySelector('[data-component="overview-cards"]')).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "PRG" }));
    // Top KPI cards are shown on PRG tab
    expect(document.querySelector('[data-component="overview-cards"]')).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    expect(screen.getByLabelText("Personal Notes")).toBeTruthy();
    expect(document.querySelector('[data-component="overview-cards"]')).toBeNull();
    expect(screen.getByRole("button", { name: "Toggle interactive help" })).toBeTruthy();
  });

  it("auto-dismisses error alerts after 7 seconds", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ code: "AUTH_ERROR", message: "Invalid credentials" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<DomainWorkbench apiBaseUrl="http://localhost:8000" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Sign In" })[0]!);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "bad@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrongpass" } });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign In to Account" }));
      await Promise.resolve();
    });

    expect(screen.getByRole("alert").textContent).toContain("AUTH_ERROR: Invalid credentials");

    act(() => {
      vi.advanceTimersByTime(ALERT_DISMISS_MS - 1);
    });
    expect(screen.getByRole("alert")).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("persists token on login, refreshes when month changes, and auto-dismisses status alerts", async () => {
    vi.useFakeTimers();
    const fetchMock = createDashboardFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    render(<DomainWorkbench apiBaseUrl="http://localhost:8000" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Sign In" })[0]!);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "member@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign In to Account" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBe("tok-123");
    expect(screen.getByText("Casey (member)")).toBeTruthy();

    await act(async () => {
      fireEvent.change(screen.getByLabelText("Active Month"), { target: { value: "2026-12" } });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("month_year=2026-12"))).toBe(true);

    act(() => {
      vi.advanceTimersByTime(ALERT_DISMISS_MS);
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps top calendar as display-only when entering May expenses under April and displays them when switching to May", async () => {
    const storedTransactions: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        });

      if (url.endsWith("/api/auth/login")) {
        return json({
          access_token: "tok-123",
          token_type: "bearer",
          user: {
            id: "u-1",
            email: "member@example.com",
            display_name: "Casey",
            role: "member",
            currency: "CAD",
            timezone: "UTC",
            created_at: "2026-04-01T00:00:00Z",
          },
        });
      }
      if (url.includes("/api/spending-plan/plans") && method === "POST") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as { month_year?: string };
        const m = parsed.month_year ?? "2026-11";
        return json({
          id: `plan-${m}`,
          user_id: "u-1",
          month_year: m,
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
              id: `cat-groc-${m}`,
              plan_id: `plan-${m}`,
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
        });
      }
      if (url.includes("/api/spending-plan/transactions") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        const txMonth = String(body.date ?? "").slice(0, 7);
        const created = {
          id: `tx-${storedTransactions.length + 1}`,
          user_id: "u-1",
          category_id: body.category_id ? `cat-groc-${txMonth}` : null,
          category_name: body.category_id ? "Groceries" : null,
          receipt_id: null,
          date: body.date,
          amount: body.amount,
          merchant: body.merchant ?? "",
          payment_method: body.payment_method ?? "debit",
          is_unsecured_debt: Boolean(body.is_unsecured_debt),
          notes: body.notes ?? "",
        };
        storedTransactions.push(created);
        return json(created, 201);
      }
      if (url.includes("/api/spending-plan/transactions") && method === "GET") {
        const parsedUrl = new URL(url);
        const start = parsedUrl.searchParams.get("start_date") ?? "";
        const end = parsedUrl.searchParams.get("end_date") ?? "";
        const filtered = storedTransactions.filter((t) => {
          const d = String(t.date);
          return (!start || d >= start) && (!end || d <= end);
        });
        return json(filtered);
      }
      if (url.includes("/api/income/cash-flow")) {
        return json({
          month_year: "2026-04",
          normalized_monthly_net_income: "4000.00",
          actual_monthly_income: "4000.00",
          total_monthly_expenses: "0.00",
          net_monthly_cash_flow: "4000.00",
          effective_hourly_take_home_rate: null,
          streams: [],
        });
      }
      if (url.includes("/api/pressure-relief/solvency")) {
        return json({
          month_year: "2026-04",
          monthly_net_income: "4000.00",
          fixed_essentials: "0.00",
          total_debt_balance: "0.00",
          total_min_debt_payments: "0.00",
          total_planned_debt_payments: "0.00",
          net_monthly_margin: "4000.00",
          debt_to_income_ratio: "0.00",
        });
      }
      if (url.includes("/api/wealth/net-worth")) {
        return json({
          total_savings: "0.00",
          total_investments: "0.00",
          total_assets: "0.00",
          total_unsecured_debt: "0.00",
          net_worth: "0.00",
        });
      }
      if (url.includes("/api/wealth/investments/forecast")) {
        return json({
          years: 10,
          starting_value: "0.00",
          total_monthly_contribution: "0.00",
          ending_value: "0.00",
          total_principal_contributed: "0.00",
          total_compounded_returns: "0.00",
          timeline: [],
          allocation_by_asset_class: [],
        });
      }
      if (url.includes("/api/recovery/streaks")) {
        return json({
          timezone: "UTC",
          today_local: "2026-04-15",
          current_streak_days: 0,
          longest_streak_days: 0,
          checked_in_today: false,
          month_summary: {
            month_year: "2026-04",
            abstinent_days: 0,
            lapse_days: 0,
            checked_in_days: 0,
            days_in_month: 30,
          },
        });
      }
      if (url.includes("/api/recovery/triggers/summary")) {
        return json({
          window_days: 30,
          total_triggers: 0,
          spent_count: 0,
          urge_to_spend_conversion_rate: "0.00",
          average_urge_intensity: "0.00",
          top_emotions: [],
        });
      }
      if (url.includes("/api/notepad")) {
        return json({
          id: "pad-1",
          user_id: "u-1",
          content: "",
          created_at: "2026-04-01T00:00:00Z",
          updated_at: "2026-04-01T00:00:00Z",
        });
      }
      return json([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<DomainWorkbench apiBaseUrl="http://localhost:8000" />);

    // Sign in
    fireEvent.click(screen.getAllByRole("button", { name: "Sign In" })[0]!);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "member@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign In to Account" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    // Switch calendar to April 2026 and open Spending tab
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Active Month"), { target: { value: "2026-04" } });
      await Promise.resolve();
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole("button", { name: "Outflow" }));

    // Enter a May expense while April is selected at the top
    fireEvent.change(screen.getByLabelText("Transaction Category"), {
      target: { value: "cat-groc-2026-04" },
    });
    fireEvent.change(screen.getByLabelText("Transaction Date"), {
      target: { value: "2026-05-10" },
    });
    fireEvent.change(screen.getByLabelText("Transaction Merchant"), {
      target: { value: "May Market" },
    });
    fireEvent.change(screen.getByLabelText("Transaction Amount"), {
      target: { value: "88.50" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record Transaction" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    // Top calendar must still be April (not hijacked)
    expect((screen.getByLabelText("Active Month") as HTMLInputElement).value).toBe("2026-04");
    expect(screen.getByRole("status").textContent).toContain("2026-05");
    expect(screen.queryByText("May Market")).toBeNull();

    // Switch top calendar to May -> May expense now displays in both list and category spending table
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Active Month"), { target: { value: "2026-05" } });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByText("May Market")).toBeTruthy();
    expect(screen.getAllByText(/88\.50/).length).toBeGreaterThan(1);
  });

  it("copies missing custom categories and planned budgets when clicking Copy Previous Month", async () => {
    const createdCategories: Array<Record<string, unknown>> = [];
    const updatedCategories: Array<{ id: string; planned_amount: string }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        });

      if (url.endsWith("/api/auth/login")) {
        return json({
          access_token: "tok-123",
          token_type: "bearer",
          user: {
            id: "u-1",
            email: "member@example.com",
            display_name: "Casey",
            role: "member",
            currency: "CAD",
            timezone: "UTC",
            created_at: "2026-04-01T00:00:00Z",
          },
        });
      }
      if (url.endsWith("/api/spending-plan/plans/2026-04") && method === "GET") {
        return json({
          id: "plan-2026-04",
          user_id: "u-1",
          month_year: "2026-04",
          computed_monthly_net_income: "4000.00",
          income_override_amount: null,
          effective_monthly_income: "4000.00",
          daily_limit: null,
          weekly_limit: null,
          fixed_essentials_total: "0.00",
          variable_total: "450.00",
          debt_payment_total: "0.00",
          savings_total: "0.00",
          total_planned_allocations: "450.00",
          unallocated_surplus: "3550.00",
          categories: [
            {
              id: "cat-apr-groc",
              plan_id: "plan-2026-04",
              user_id: "u-1",
              parent_category_id: null,
              name: "Groceries",
              type: "variable",
              planned_amount: "400.00",
              sort_order: 1,
              is_system_template: true,
              is_archived: false,
            },
            {
              id: "cat-apr-custom",
              plan_id: "plan-2026-04",
              user_id: "u-1",
              parent_category_id: null,
              name: "Subscriptions",
              type: "variable",
              planned_amount: "50.00",
              sort_order: 100,
              is_system_template: false,
              is_archived: false,
            },
          ],
        });
      }
      if (url.includes("/api/spending-plan/plans") && method === "POST") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as { month_year?: string };
        const m = parsed.month_year ?? "2026-05";
        return json({
          id: `plan-${m}`,
          user_id: "u-1",
          month_year: m,
          computed_monthly_net_income: "4000.00",
          income_override_amount: null,
          effective_monthly_income: "4000.00",
          daily_limit: null,
          weekly_limit: null,
          fixed_essentials_total: "0.00",
          variable_total: "0.00",
          debt_payment_total: "0.00",
          savings_total: "0.00",
          total_planned_allocations: "0.00",
          unallocated_surplus: "4000.00",
          categories: [
            {
              id: `cat-groc-${m}`,
              plan_id: `plan-${m}`,
              user_id: "u-1",
              parent_category_id: null,
              name: "Groceries",
              type: "variable",
              planned_amount: "0.00",
              sort_order: 1,
              is_system_template: true,
              is_archived: false,
            },
          ],
        });
      }
      if (url.endsWith("/api/spending-plan/categories") && method === "POST") {
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        createdCategories.push(body);
        return json({ id: "cat-may-custom", user_id: "u-1", is_system_template: false, is_archived: false, parent_category_id: null, ...body }, 201);
      }
      if (url.includes("/api/spending-plan/categories/") && method === "PATCH") {
        const id = url.split("/").pop() ?? "";
        const body = JSON.parse(String(init?.body ?? "{}")) as { planned_amount: string };
        updatedCategories.push({ id, planned_amount: body.planned_amount });
        return json({ id, planned_amount: body.planned_amount });
      }
      if (url.includes("/api/income/cash-flow")) {
        return json({
          month_year: "2026-05",
          normalized_monthly_net_income: "4000.00",
          actual_monthly_income: "4000.00",
          total_monthly_expenses: "0.00",
          net_monthly_cash_flow: "4000.00",
          effective_hourly_take_home_rate: null,
          streams: [],
        });
      }
      if (url.includes("/api/pressure-relief/solvency")) {
        return json({
          month_year: "2026-05",
          monthly_net_income: "4000.00",
          fixed_essentials: "0.00",
          total_debt_balance: "0.00",
          total_min_debt_payments: "0.00",
          total_planned_debt_payments: "0.00",
          net_monthly_margin: "4000.00",
          debt_to_income_ratio: "0.00",
        });
      }
      if (url.includes("/api/wealth/net-worth")) {
        return json({
          total_savings: "0.00",
          total_investments: "0.00",
          total_assets: "0.00",
          total_unsecured_debt: "0.00",
          net_worth: "0.00",
        });
      }
      if (url.includes("/api/wealth/investments/forecast")) {
        return json({
          years: 10,
          starting_value: "0.00",
          total_monthly_contribution: "0.00",
          ending_value: "0.00",
          total_principal_contributed: "0.00",
          total_compounded_returns: "0.00",
          timeline: [],
          allocation_by_asset_class: [],
        });
      }
      if (url.includes("/api/recovery/streaks")) {
        return json({
          timezone: "UTC",
          today_local: "2026-05-15",
          current_streak_days: 0,
          longest_streak_days: 0,
          checked_in_today: false,
          month_summary: {
            month_year: "2026-05",
            abstinent_days: 0,
            lapse_days: 0,
            checked_in_days: 0,
            days_in_month: 31,
          },
        });
      }
      if (url.includes("/api/recovery/triggers/summary")) {
        return json({
          window_days: 30,
          total_triggers: 0,
          spent_count: 0,
          urge_to_spend_conversion_rate: "0.00",
          average_urge_intensity: "0.00",
          top_emotions: [],
        });
      }
      if (url.includes("/api/notepad")) {
        return json({
          id: "pad-1",
          user_id: "u-1",
          content: "",
          created_at: "2026-05-01T00:00:00Z",
          updated_at: "2026-05-01T00:00:00Z",
        });
      }
      return json([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<DomainWorkbench apiBaseUrl="http://localhost:8000" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Sign In" })[0]!);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "member@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign In to Account" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.change(screen.getByLabelText("Active Month"), { target: { value: "2026-05" } });
      await Promise.resolve();
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole("button", { name: "Outflow" }));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy Previous Month" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(createdCategories).toEqual([
      expect.objectContaining({
        plan_id: "plan-2026-05",
        name: "Subscriptions",
        type: "variable",
        planned_amount: "50.00",
      }),
    ]);
    expect(updatedCategories).toEqual([{ id: "cat-groc-2026-05", planned_amount: "400.00" }]);
  });

  it("preserves custom Category Spending date range data when updating category spending goals", async () => {
    let plannedGroceries = "400.00";
    const allTransactions = [
      {
        id: "tx-apr-1",
        user_id: "u-1",
        category_id: "cat-groc-2026-04",
        category_name: "Groceries",
        receipt_id: null,
        date: "2026-04-12",
        amount: "125.00",
        merchant: "Fresh Market",
        is_unsecured_debt: false,
        notes: "",
      },
    ];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        });

      if (url.endsWith("/api/auth/login")) {
        return json({
          access_token: "tok-123",
          token_type: "bearer",
          user: {
            id: "u-1",
            email: "member@example.com",
            display_name: "Casey",
            role: "member",
            currency: "CAD",
            timezone: "UTC",
            created_at: "2026-04-01T00:00:00Z",
          },
        });
      }
      if (url.includes("/api/spending-plan/categories/") && method === "PATCH") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { planned_amount?: string };
        if (body.planned_amount) plannedGroceries = body.planned_amount;
        return json({
          id: "cat-groc-2026-11",
          plan_id: "plan-2026-11",
          user_id: "u-1",
          parent_category_id: null,
          name: "Groceries",
          type: "variable",
          planned_amount: plannedGroceries,
          sort_order: 1,
          is_system_template: true,
          is_archived: false,
        });
      }
      if (url.includes("/api/spending-plan/plans") && method === "POST") {
        return json({
          id: "plan-2026-11",
          user_id: "u-1",
          month_year: "2026-11",
          computed_monthly_net_income: "4000.00",
          income_override_amount: null,
          effective_monthly_income: "4000.00",
          daily_limit: null,
          weekly_limit: null,
          fixed_essentials_total: "0.00",
          variable_total: plannedGroceries,
          debt_payment_total: "0.00",
          savings_total: "0.00",
          total_planned_allocations: plannedGroceries,
          unallocated_surplus: "3500.00",
          categories: [
            {
              id: "cat-groc-2026-11",
              plan_id: "plan-2026-11",
              user_id: "u-1",
              parent_category_id: null,
              name: "Groceries",
              type: "variable",
              planned_amount: plannedGroceries,
              sort_order: 1,
              is_system_template: true,
              is_archived: false,
            },
          ],
        });
      }
      if (url.includes("/api/spending-plan/transactions") && method === "GET") {
        const parsed = new URL(url);
        const start = parsed.searchParams.get("start_date") ?? "";
        const end = parsed.searchParams.get("end_date") ?? "";
        return json(
          allTransactions.filter((t) => (!start || t.date >= start) && (!end || t.date <= end)),
        );
      }
      return json([]);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<DomainWorkbench apiBaseUrl="http://localhost:8000" />);
    fireEvent.click(screen.getAllByRole("button", { name: "Sign In" })[0]!);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "member@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Sign In to Account" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    fireEvent.click(screen.getByRole("button", { name: "Outflow" }));

    // Set a custom date range covering April (while top month is 2026-11)
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Spending Range Start"), {
        target: { value: "2026-04-01" },
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getAllByText(/\$125\.00/).length).toBeGreaterThan(0);

    // Update Groceries spending goal -> table must keep showing the $125.00 custom range spending
    fireEvent.change(screen.getByLabelText("Planned amount for Groceries"), {
      target: { value: "550.00" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getAllByText(/\$125\.00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\$550\.00/).length).toBeGreaterThan(0);
  });
});
