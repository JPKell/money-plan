/**
 * Purpose: Verify merchant typo/duplicate grouping, search filtering, multi-select, and merge submission in MerchantMergePanel.
 * Role: test
 * Patterns: contract-first-test
 * Tests: frontend/tests/MerchantMergePanel.test.tsx
 * Invariants: Only sends non-empty merge requests; detects close typo pairs deterministically without external dependencies.
 */

import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  MerchantMergePanel,
  findSimilarMerchantGroups,
} from "../src/components/MerchantMergePanel";
import type { MerchantSummaryItem } from "../src/types/api";

const SAMPLE_MERCHANTS: MerchantSummaryItem[] = [
  {
    name: "Walmart",
    transaction_count: 10,
    recurring_count: 0,
    last_category: "Groceries",
    categories: ["Groceries", "Household"],
  },
  { name: "Wallmart", transaction_count: 2, recurring_count: 0, last_category: "Groceries", categories: ["Groceries"] },
  { name: "walmart", transaction_count: 1, recurring_count: 1, last_category: "Groceries", categories: ["Groceries"] },
  { name: "Shell Gas", transaction_count: 5, recurring_count: 0, last_category: "Transportation", categories: ["Transportation"] },
];

describe("MerchantMergePanel", () => {
  it("groups close typo and case variants while keeping unrelated merchants separate", () => {
    const groups = findSimilarMerchantGroups(SAMPLE_MERCHANTS);
    expect(groups.length).toBe(1);
    expect(groups[0]!.suggestedTarget).toBe("Walmart");
    expect(groups[0]!.members.map((m) => m.name).sort()).toEqual([
      "Wallmart",
      "Walmart",
      "walmart",
    ]);
  });

  it("loads merchants on expand, supports 1-click typo group selection, and submits merge request", async () => {
    const onLoadMerchants = vi.fn(async () => SAMPLE_MERCHANTS);
    const onMergeMerchants = vi.fn(async () => ({
      target_name: "Walmart",
      merged_sources: ["Wallmart", "walmart"],
      transactions_updated: 3,
      recurring_updated: 1,
    }));

    render(
      <MerchantMergePanel
        isAuthenticated={true}
        onLoadMerchants={onLoadMerchants}
        onMergeMerchants={onMergeMerchants}
      />,
    );

    // Expand section
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Merge \/ Clean Up Payees/i }));
      await Promise.resolve();
    });

    expect(onLoadMerchants).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Wallmart")).toBeTruthy();
    expect(screen.getByText("Shell Gas")).toBeTruthy();
    expect(screen.getByText("Household")).toBeTruthy();

    // Click the auto-detected duplicate group chip
    fireEvent.click(screen.getByTestId("similar-group-0"));

    const targetInput = screen.getByLabelText("Target Payee Name") as HTMLInputElement;
    expect(targetInput.value).toBe("Walmart");

    // Submit merge
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Merge Selected/i }));
      await Promise.resolve();
    });

    expect(onMergeMerchants).toHaveBeenCalledWith({
      source_names: ["Wallmart", "walmart"],
      target_name: "Walmart",
      include_recurring: true,
    });
  });
});
