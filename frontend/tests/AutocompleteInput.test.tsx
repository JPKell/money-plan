/**
 * Purpose: Verify debounced AJAX autocomplete fetching, keyboard navigation, mouse selection, and local fallback for AutocompleteInput.
 * Role: test
 * Patterns: contract-first-test
 * Tests: frontend/tests/AutocompleteInput.test.tsx
 * Invariants: Renders an accessible combobox input; ignores stale out-of-order AJAX responses; supports click and keyboard selection.
 */

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AutocompleteInput } from "../src/components/AutocompleteInput";
import type { SuggestionItem } from "../src/types/api";

describe("AutocompleteInput", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fetches suggestions via debounced AJAX on focus/typing and fills value on click", async () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const onSelectSuggestion = vi.fn();
    const fetcher = vi.fn(async (q: string): Promise<SuggestionItem[]> => {
      if (q.toLowerCase().includes("wal")) {
        return [
          { value: "Walmart", count: 5, hint: "Groceries" },
          { value: "Walmart", count: 2, hint: "Household" },
          { value: "Walgreens", count: 2, hint: "Pharmacy" },
        ];
      }
      return [{ value: "Costco", count: 8, hint: "Groceries" }];
    });

    const { rerender } = render(
      <AutocompleteInput
        aria-label="Expense Merchant"
        placeholder="Merchant / payee"
        value=""
        onChange={onChange}
        onFetchSuggestions={fetcher}
        onSelectSuggestion={onSelectSuggestion}
      />,
    );

    const input = screen.getByLabelText("Expense Merchant");
    await act(async () => {
      fireEvent.focus(input);
      await Promise.resolve();
    });
    expect(fetcher).toHaveBeenCalledWith("");
    expect(screen.getByText("Costco")).toBeTruthy();

    // Type "wal" and advance debounce timer
    fireEvent.change(input, { target: { value: "wal" } });
    expect(onChange).toHaveBeenCalledWith("wal");

    rerender(
      <AutocompleteInput
        aria-label="Expense Merchant"
        placeholder="Merchant / payee"
        value="wal"
        onChange={onChange}
        onFetchSuggestions={fetcher}
        onSelectSuggestion={onSelectSuggestion}
      />,
    );

    await act(async () => {
      vi.advanceTimersByTime(160);
      await Promise.resolve();
    });
    expect(fetcher).toHaveBeenCalledWith("wal");
    expect(screen.getAllByText("Walmart").length).toBe(2);
    expect(screen.getByText("Groceries")).toBeTruthy();
    expect(screen.getByText("Household")).toBeTruthy();

    // Select Walmart (Household) via mouseDown
    fireEvent.mouseDown(screen.getByText("Household"));
    expect(onChange).toHaveBeenCalledWith("Walmart");
    expect(onSelectSuggestion).toHaveBeenCalledWith({
      value: "Walmart",
      count: 2,
      hint: "Household",
    });
  });

  it("supports ArrowDown + Enter keyboard selection and merges localSuggestions fallback", async () => {
    const onChange = vi.fn();
    render(
      <AutocompleteInput
        aria-label="Creditor"
        value="ch"
        onChange={onChange}
        localSuggestions={["Chase Sapphire", "CIBC Visa", "Capital One"]}
      />,
    );

    const input = screen.getByLabelText("Creditor");
    await act(async () => {
      fireEvent.focus(input);
      await Promise.resolve();
    });

    expect(screen.getByText("Chase Sapphire")).toBeTruthy();
    expect(screen.queryByText("Capital One")).toBeNull();

    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("Chase Sapphire");
  });
});
