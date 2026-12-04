/**
 * Purpose: Pure TypeScript formatting utilities for Decimal currency strings and percentages.
 * Role: util
 * Patterns: none
 * Tests: frontend/tests/format.test.ts
 * Invariants: Never uses floating-point arithmetic to mutate stored ledger values; formatting only.
 */

export function formatCurrency(amount: string | number, currency: string = "CAD"): string {
  const numeric = typeof amount === "number" ? amount : Number.parseFloat(amount);
  if (!Number.isFinite(numeric)) {
    return `${currency} 0.00`;
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numeric);
}

export function formatPercent(value: string | number, decimals: number = 1): string {
  const numeric = typeof value === "number" ? value : Number.parseFloat(value);
  if (!Number.isFinite(numeric)) {
    return "0.0%";
  }
  return `${numeric.toFixed(decimals)}%`;
}

export const MIN_DATE_YEARS_PAST = 5;
export const MAX_DATE_YEARS_FUTURE = 30;

function shiftCalendarYears(base: Date, deltaYears: number): string {
  const year = base.getFullYear() + deltaYears;
  const month = base.getMonth() + 1;
  const lastDay = new Date(year, month, 0).getDate();
  const day = Math.min(base.getDate(), lastDay);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function getAllowedDateBounds(reference: Date = new Date()): {
  minDate: string;
  maxDate: string;
} {
  return {
    minDate: shiftCalendarYears(reference, -MIN_DATE_YEARS_PAST),
    maxDate: shiftCalendarYears(reference, MAX_DATE_YEARS_FUTURE),
  };
}

export function isDateInAllowedRange(isoDate: string, reference: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const { minDate, maxDate } = getAllowedDateBounds(reference);
  return isoDate >= minDate && isoDate <= maxDate;
}

/**
 * Return the local calendar year-month string ("YYYY-MM") for the given reference date.
 */
export function getCurrentMonthYear(reference: Date = new Date()): string {
  const year = reference.getFullYear();
  const month = reference.getMonth() + 1;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}
