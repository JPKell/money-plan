import { describe, expect, it } from "vitest";
import {
  formatCurrency,
  formatPercent,
  getAllowedDateBounds,
  getCurrentMonthYear,
  isDateInAllowedRange,
} from "../src/lib/format";

describe("format utilities", () => {
  it("formats currency strings cleanly and defaults to CAD", () => {
    expect(formatCurrency("1234.50")).toBe("CA$1,234.50");
    expect(formatCurrency("1234.50", "USD")).toBe("$1,234.50");
    expect(formatCurrency(0, "CAD")).toBe("CA$0.00");
    expect(formatCurrency("invalid", "CAD")).toBe("CAD 0.00");
  });

  it("formats percentages safely", () => {
    expect(formatPercent("19.99", 2)).toBe("19.99%");
    expect(formatPercent("bad", 1)).toBe("0.0%");
  });

  it("computes allowed date bounds (-5y to +30y) and rejects out-of-range typos", () => {
    const ref = new Date(2024, 1, 29); // Feb 29, 2024 (leap day)
    expect(getAllowedDateBounds(ref)).toEqual({
      minDate: "2019-02-28",
      maxDate: "2054-02-28",
    });
    expect(isDateInAllowedRange("2024-06-15", ref)).toBe(true);
    expect(isDateInAllowedRange("0008-06-15", ref)).toBe(false);
    expect(isDateInAllowedRange("2018-12-31", ref)).toBe(false);
    expect(isDateInAllowedRange("2055-01-01", ref)).toBe(false);
  });

  it("returns the current local calendar month as YYYY-MM", () => {
    expect(getCurrentMonthYear(new Date(2026, 0, 5))).toBe("2026-01");
    expect(getCurrentMonthYear(new Date(2026, 11, 1))).toBe("2026-12");
  });
});
