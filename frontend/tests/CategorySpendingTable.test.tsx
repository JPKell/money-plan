import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CategorySpendingTable } from "../src/components/CategorySpendingTable";

describe("CategorySpendingTable", () => {
  it("defaults to current month and switches cleanly between day, week, and month views", () => {
    const onRangeChange = vi.fn();
    render(
      <CategorySpendingTable
        currency="USD"
        monthYear="2026-11"
        categories={[
          {
            id: "c1",
            plan_id: "p1",
            user_id: "u1",
            parent_category_id: null,
            name: "Groceries",
            type: "variable",
            planned_amount: "400.00",
            sort_order: 1,
            is_system_template: true,
            is_archived: false,
          },
        ]}
        transactions={[
          {
            id: "t1",
            user_id: "u1",
            category_id: "c1",
            receipt_id: null,
            date: "2026-11-05",
            amount: "75.00",
            merchant: "Market",
            is_unsecured_debt: false,
            notes: "",
          },
          {
            id: "t2",
            user_id: "u1",
            category_id: "c1",
            receipt_id: null,
            date: "2026-11-18",
            amount: "125.00",
            merchant: "Supermarket",
            is_unsecured_debt: false,
            notes: "",
          },
        ]}
        onRangeChange={onRangeChange}
      />,
    );

    expect((screen.getByLabelText("Spending Range Start") as HTMLInputElement).value).toBe(
      "2026-11-01",
    );
    expect((screen.getByLabelText("Spending Range End") as HTMLInputElement).value).toBe(
      "2026-11-30",
    );
    expect(screen.getAllByText("$200.00").length).toBeGreaterThan(0);

    // Switch to Day view
    fireEvent.click(screen.getByRole("button", { name: "day" }));
    expect(screen.getByText("11-05")).toBeTruthy();
    expect(screen.getByText("11-18")).toBeTruthy();

    // Switch to Month view & extend range
    fireEvent.click(screen.getByRole("button", { name: "month" }));
    expect(screen.getByText("2026-11")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Spending Range Start"), {
      target: { value: "2026-10-01" },
    });
    expect(onRangeChange).toHaveBeenCalledWith("2026-10-01", "2026-11-30");
    expect(screen.getByText("2026-10")).toBeTruthy();
  });

  it("maps cross-month category IDs via category_name and never drops unmatched categories", () => {
    render(
      <CategorySpendingTable
        currency="USD"
        monthYear="2026-05"
        categories={[
          {
            id: "may-groceries",
            plan_id: "plan-may",
            user_id: "u1",
            parent_category_id: null,
            name: "Groceries",
            type: "variable",
            planned_amount: "300.00",
            sort_order: 1,
            is_system_template: true,
            is_archived: false,
          },
        ]}
        transactions={[
          {
            id: "t-cross",
            user_id: "u1",
            category_id: "april-groceries",
            category_name: "Groceries",
            receipt_id: null,
            date: "2026-05-10",
            amount: "80.00",
            merchant: "Fresh Market",
            is_unsecured_debt: false,
            notes: "",
          },
          {
            id: "t-other-named",
            user_id: "u1",
            category_id: "april-custom",
            category_name: "Hobbies",
            receipt_id: null,
            date: "2026-05-11",
            amount: "25.00",
            merchant: "Craft Store",
            is_unsecured_debt: false,
            notes: "",
          },
          {
            id: "t-orphan",
            user_id: "u1",
            category_id: "unknown-old-cat",
            receipt_id: null,
            date: "2026-05-12",
            amount: "15.00",
            merchant: "Corner Shop",
            is_unsecured_debt: false,
            notes: "",
          },
        ]}
      />,
    );

    // Groceries picks up the cross-month transaction via category_name
    expect(screen.getAllByText("$80.00").length).toBeGreaterThan(0);
    // Named custom category not in May plan still displays under its name
    expect(screen.getByText("Hobbies")).toBeTruthy();
    expect(screen.getAllByText("$25.00").length).toBeGreaterThan(0);
    // Orphan category ID without name falls back to Uncategorized rather than vanishing
    expect(screen.getByText("Uncategorized")).toBeTruthy();
    expect(screen.getAllByText("$15.00").length).toBeGreaterThan(0);
    // Grand total includes all 3 transactions ($80 + $25 + $15 = $120)
    expect(screen.getAllByText("$120.00").length).toBeGreaterThan(0);
  });

  it("supports toggling an average column that updates dynamically for day, week, and month views", () => {
    render(
      <CategorySpendingTable
        currency="USD"
        monthYear="2026-11"
        categories={[
          {
            id: "c1",
            plan_id: "p1",
            user_id: "u1",
            parent_category_id: null,
            name: "Groceries",
            type: "variable",
            planned_amount: "400.00",
            sort_order: 1,
            is_system_template: true,
            is_archived: false,
          },
        ]}
        transactions={[
          {
            id: "t1",
            user_id: "u1",
            category_id: "c1",
            receipt_id: null,
            date: "2026-11-05",
            amount: "150.00",
            merchant: "Market",
            is_unsecured_debt: false,
            notes: "",
          },
          {
            id: "t2",
            user_id: "u1",
            category_id: "c1",
            receipt_id: null,
            date: "2026-11-18",
            amount: "150.00",
            merchant: "Supermarket",
            is_unsecured_debt: false,
            notes: "",
          },
        ]}
      />,
    );

    const toggle = screen.getByLabelText("Show average column") as HTMLInputElement;
    expect(toggle.checked).toBe(true);

    // Default granularity is Week (2026-11 spans 6 week buckets -> $300 / 6 = $50.00)
    expect(screen.getByText("Avg/Week")).toBeTruthy();
    expect(screen.getAllByText("$50.00").length).toBeGreaterThanOrEqual(2); // row + total

    // Switch to Day (30 days in Nov -> $300 / 30 = $10.00)
    fireEvent.click(screen.getByRole("button", { name: "day" }));
    expect(screen.getByText("Avg/Day")).toBeTruthy();
    expect(screen.getAllByText("$10.00").length).toBeGreaterThanOrEqual(2);

    // Switch to Month (1 month -> $300 / 1 = $300.00; extend to 2 months -> $150.00)
    fireEvent.click(screen.getByRole("button", { name: "month" }));
    expect(screen.getByText("Avg/Month")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Spending Range Start"), {
      target: { value: "2026-10-01" },
    });
    expect(screen.getAllByText("$150.00").length).toBeGreaterThanOrEqual(2);

    // Toggle off hides the column
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(false);
    expect(screen.queryByText("Avg/Month")).toBeNull();
  });
});
