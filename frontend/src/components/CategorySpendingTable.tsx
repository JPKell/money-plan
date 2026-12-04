"use client";
/**
 * Purpose: Render a Spending Plan category-by-spending table grouped by Day, Week, or Month over a customizable date range.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/CategorySpendingTable.test.tsx
 * Invariants: Defaults range to the active month; aggregates transactions purely from props; notifies parent on range change.
 */

import { useEffect, useMemo, useState } from "react";
import { formatCurrency, getAllowedDateBounds } from "../lib/format";
import type { BudgetCategoryRead, TransactionRead } from "../types/api";
import { CollapsibleCard } from "./CollapsibleCard";

export type SpendingGranularity = "day" | "week" | "month";

export interface CategorySpendingTableProps {
  currency: string;
  monthYear: string;
  categories: BudgetCategoryRead[];
  transactions: TransactionRead[];
  selectedRange?: { startDate: string; endDate: string } | null;
  onRangeChange?: (startDate: string, endDate: string) => void | Promise<void>;
}

interface TimeBucket {
  key: string;
  label: string;
}

function getMonthBounds(monthYear: string): { start: string; end: string } {
  const [yStr, mStr] = monthYear.split("-");
  let y = Number(yStr);
  let m = Number(mStr);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) {
    const now = new Date();
    y = now.getFullYear();
    m = now.getMonth() + 1;
  }
  const lastDay = new Date(y, m, 0).getDate();
  const mm = String(m).padStart(2, "0");
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(lastDay).padStart(2, "0")}` };
}

function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y || new Date().getFullYear(), (m || 1) - 1, d || 1));
}

function formatIsoDate(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function startOfWeekUtc(dt: Date): Date {
  const copy = new Date(dt.getTime());
  const day = copy.getUTCDay(); // 0=Sun
  const diff = (day + 6) % 7; // Monday start
  copy.setUTCDate(copy.getUTCDate() - diff);
  return copy;
}

function bucketKeyForDate(isoDate: string, granularity: SpendingGranularity): string {
  if (granularity === "month") return isoDate.slice(0, 7);
  if (granularity === "day") return isoDate;
  return formatIsoDate(startOfWeekUtc(parseIsoDate(isoDate)));
}

function buildBuckets(
  startIso: string,
  endIso: string,
  granularity: SpendingGranularity,
): TimeBucket[] {
  if (!startIso || !endIso || startIso > endIso) return [];
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  const buckets: TimeBucket[] = [];
  const seen = new Set<string>();

  if (granularity === "day") {
    const cur = new Date(start.getTime());
    let guard = 0;
    while (cur <= end && guard < 93) {
      const iso = formatIsoDate(cur);
      buckets.push({ key: iso, label: iso.slice(5) });
      cur.setUTCDate(cur.getUTCDate() + 1);
      guard += 1;
    }
    return buckets;
  }

  if (granularity === "week") {
    const cur = startOfWeekUtc(start);
    let guard = 0;
    while (cur <= end && guard < 54) {
      const key = formatIsoDate(cur);
      if (!seen.has(key)) {
        seen.add(key);
        buckets.push({ key, label: `Wk ${key.slice(5)}` });
      }
      cur.setUTCDate(cur.getUTCDate() + 7);
      guard += 1;
    }
    return buckets;
  }

  // Month
  let year = start.getUTCFullYear();
  let month = start.getUTCMonth();
  const endYear = end.getUTCFullYear();
  const endMonth = end.getUTCMonth();
  let guard = 0;
  while ((year < endYear || (year === endYear && month <= endMonth)) && guard < 36) {
    const key = `${year}-${String(month + 1).padStart(2, "0")}`;
    buckets.push({ key, label: key });
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
    guard += 1;
  }
  return buckets;
}

export function CategorySpendingTable({
  currency,
  monthYear,
  categories,
  transactions,
  selectedRange = null,
  onRangeChange,
}: CategorySpendingTableProps) {
  const { minDate, maxDate } = getAllowedDateBounds();
  const defaultBounds = useMemo(() => getMonthBounds(monthYear), [monthYear]);
  const [granularity, setGranularity] = useState<SpendingGranularity>("week");
  const [startDate, setStartDate] = useState<string>(
    selectedRange?.startDate ?? defaultBounds.start,
  );
  const [endDate, setEndDate] = useState<string>(selectedRange?.endDate ?? defaultBounds.end);
  const [hideEmptyDays, setHideEmptyDays] = useState<boolean>(false);
  const [showAverage, setShowAverage] = useState<boolean>(true);

  useEffect(() => {
    setStartDate(selectedRange?.startDate ?? defaultBounds.start);
    setEndDate(selectedRange?.endDate ?? defaultBounds.end);
  }, [defaultBounds.start, defaultBounds.end, selectedRange?.startDate, selectedRange?.endDate]);

  const rangedTransactions = useMemo(
    () => transactions.filter((tx) => tx.date >= startDate && tx.date <= endDate),
    [transactions, startDate, endDate],
  );

  const allBuckets = useMemo(
    () => buildBuckets(startDate, endDate, granularity),
    [startDate, endDate, granularity],
  );

  const activeCats = useMemo(
    () => categories.filter((c) => !c.is_archived),
    [categories],
  );

  // Build matrix: rowId -> bucketKey -> sum (resolves cross-month categories by name, never drops expenses)
  const { matrix, activeBucketKeys, extraNamedRows, uncategorizedTotal } = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    const activeKeys = new Set<string>();
    const activeById = new Map<string, BudgetCategoryRead>();
    const activeByName = new Map<string, BudgetCategoryRead>();
    for (const cat of activeCats) {
      activeById.set(cat.id, cat);
      const norm = cat.name.trim().toLowerCase();
      if (norm && !activeByName.has(norm)) activeByName.set(norm, cat);
    }

    const extraNames = new Map<string, string>();
    let uncatTotal = 0;

    for (const tx of rangedTransactions) {
      let rowKey: string;
      if (tx.category_id && activeById.has(tx.category_id)) {
        rowKey = tx.category_id;
      } else {
        const txCatName = tx.category_name?.trim() ?? "";
        const byName = txCatName ? activeByName.get(txCatName.toLowerCase()) : undefined;
        if (byName) {
          rowKey = byName.id;
        } else if (txCatName) {
          rowKey = `__named__:${txCatName.toLowerCase()}`;
          if (!extraNames.has(rowKey)) extraNames.set(rowKey, txCatName);
        } else {
          rowKey = "__uncategorized__";
        }
      }

      const bKey = bucketKeyForDate(tx.date, granularity);
      activeKeys.add(bKey);
      const amt = Number(tx.amount) || 0;
      if (rowKey === "__uncategorized__") uncatTotal += amt;
      let rowMap = map.get(rowKey);
      if (!rowMap) {
        rowMap = new Map<string, number>();
        map.set(rowKey, rowMap);
      }
      rowMap.set(bKey, (rowMap.get(bKey) ?? 0) + amt);
    }
    return {
      matrix: map,
      activeBucketKeys: activeKeys,
      extraNamedRows: extraNames,
      uncategorizedTotal: uncatTotal,
    };
  }, [activeCats, rangedTransactions, granularity]);

  const visibleBuckets = useMemo(() => {
    if (granularity === "day" && hideEmptyDays && activeBucketKeys.size > 0) {
      return allBuckets.filter((b) => activeBucketKeys.has(b.key));
    }
    return allBuckets;
  }, [allBuckets, granularity, hideEmptyDays, activeBucketKeys]);

  const rows = useMemo(() => {
    const list: Array<{
      id: string;
      name: string;
      type: string;
      planned: number;
      total: number;
      remaining: number;
      rowMap: Map<string, number> | undefined;
    }> = activeCats.map((cat) => {
      const rowMap = matrix.get(cat.id);
      const total = visibleBuckets.reduce((acc, b) => acc + (rowMap?.get(b.key) ?? 0), 0);
      const planned = Number(cat.planned_amount) || 0;
      return {
        id: cat.id,
        name: cat.name,
        type: cat.type,
        planned,
        total,
        remaining: planned - total,
        rowMap,
      };
    });
    for (const [rowKey, displayName] of extraNamedRows.entries()) {
      const rowMap = matrix.get(rowKey);
      const total = visibleBuckets.reduce((acc, b) => acc + (rowMap?.get(b.key) ?? 0), 0);
      if (total > 0) {
        list.push({
          id: rowKey,
          name: displayName,
          type: "other" as const,
          planned: 0,
          total,
          remaining: -total,
          rowMap,
        });
      }
    }
    if (uncategorizedTotal > 0) {
      const rowMap = matrix.get("__uncategorized__");
      list.push({
        id: "__uncategorized__",
        name: "Uncategorized",
        type: "other" as const,
        planned: 0,
        total: uncategorizedTotal,
        remaining: -uncategorizedTotal,
        rowMap,
      });
    }
    return list;
  }, [activeCats, matrix, visibleBuckets, extraNamedRows, uncategorizedTotal]);

  const grandPlanned = rows.reduce((acc, r) => acc + r.planned, 0);
  const grandTotal = rows.reduce((acc, r) => acc + r.total, 0);
  const columnTotals = visibleBuckets.map((b) =>
    rows.reduce((acc, r) => acc + (r.rowMap?.get(b.key) ?? 0), 0),
  );
  const periodCount = Math.max(1, allBuckets.length);
  const averageLabel =
    granularity === "day" ? "Avg/Day" : granularity === "week" ? "Avg/Week" : "Avg/Month";
  const averageUnitPlural =
    granularity === "day" ? "days" : granularity === "week" ? "weeks" : "months";
  const grandAverage = grandTotal / periodCount;

  function handleStartChange(nextStart: string): void {
    setStartDate(nextStart);
    if (nextStart && endDate && nextStart <= endDate) {
      void onRangeChange?.(nextStart, endDate);
    }
  }

  function handleEndChange(nextEnd: string): void {
    setEndDate(nextEnd);
    if (startDate && nextEnd && startDate <= nextEnd) {
      void onRangeChange?.(startDate, nextEnd);
    }
  }

  function handleResetMonth(): void {
    setStartDate(defaultBounds.start);
    setEndDate(defaultBounds.end);
    void onRangeChange?.(defaultBounds.start, defaultBounds.end);
  }

  return (
    <CollapsibleCard
      cardId="spending-category-matrix"
      dataComponent="category-spending-table"
      dataHelpTitle="Category Spending Table"
      dataHelp="View spending per category grouped by Day, Week, or Month across any custom date range (defaults to the active month). Remaining = Planned minus Range Total."
      className="sm:p-6"
      bodyClassName="space-y-4"
      title={`Category Spending (${startDate} – ${endDate})`}
      titleClassName="text-lg font-semibold text-slate-900"
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Spending Table Granularity"
            className="flex rounded-lg bg-slate-100 p-1 text-xs"
          >
            {(["day", "week", "month"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGranularity(g)}
                className={`rounded-md px-3 py-1 font-medium capitalize transition ${
                  granularity === g
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-1 text-xs text-slate-600">
            From
            <input
              aria-label="Spending Range Start"
              type="date"
              min={minDate}
              max={maxDate}
              value={startDate}
              onChange={(e) => handleStartChange(e.target.value)}
              className="rounded-md border border-slate-300 px-2 py-1 text-xs"
            />
          </label>
          <label className="flex items-center gap-1 text-xs text-slate-600">
            To
            <input
              aria-label="Spending Range End"
              type="date"
              min={minDate}
              max={maxDate}
              value={endDate}
              onChange={(e) => handleEndChange(e.target.value)}
              className="rounded-md border border-slate-300 px-2 py-1 text-xs"
            />
          </label>
          <button
            type="button"
            onClick={handleResetMonth}
            className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Current Month
          </button>
        </div>
      }
    >

      <div className="flex flex-wrap items-center gap-4">
        <label className="inline-flex items-center gap-2 text-xs text-slate-600">
          <input
            aria-label="Show average column"
            type="checkbox"
            checked={showAverage}
            onChange={(e) => setShowAverage(e.target.checked)}
          />
          Show {averageLabel} column
        </label>

        {granularity === "day" && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={hideEmptyDays}
              onChange={(e) => setHideEmptyDays(e.target.checked)}
            />
            Only show days with recorded spending
          </label>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="border-b border-slate-200 uppercase text-slate-500">
            <tr>
              <th className="sticky left-0 bg-white py-2 pr-4">Category</th>
              <th className="py-2 pr-3 text-right">Planned/Mo</th>
              {visibleBuckets.map((b) => (
                <th key={b.key} className="whitespace-nowrap px-2 py-2 text-right">
                  {b.label}
                </th>
              ))}
              <th className="whitespace-nowrap py-2 pl-3 text-right">Range Total</th>
              {showAverage && (
                <th
                  title={`Average across ${periodCount} ${averageUnitPlural} in selected range`}
                  className="whitespace-nowrap py-2 pl-3 text-right"
                >
                  {averageLabel}
                </th>
              )}
              <th className="whitespace-nowrap py-2 pl-3 text-right">Remaining</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="sticky left-0 bg-white py-2 pr-4 font-medium text-slate-900">
                  {row.name}
                </td>
                <td className="py-2 pr-3 text-right font-mono text-slate-600">
                  {formatCurrency(row.planned.toFixed(2), currency)}
                </td>
                {visibleBuckets.map((b) => {
                  const val = row.rowMap?.get(b.key) ?? 0;
                  return (
                    <td
                      key={`${row.id}-${b.key}`}
                      className={`whitespace-nowrap px-2 py-2 text-right font-mono ${
                        val > 0 ? "font-semibold text-slate-900" : "text-slate-400"
                      }`}
                    >
                      {val > 0 ? formatCurrency(val.toFixed(2), currency) : "—"}
                    </td>
                  );
                })}
                <td className="whitespace-nowrap py-2 pl-3 text-right font-mono font-semibold text-slate-900">
                  {formatCurrency(row.total.toFixed(2), currency)}
                </td>
                {showAverage && (
                  <td className="whitespace-nowrap py-2 pl-3 text-right font-mono text-slate-700">
                    {formatCurrency((row.total / periodCount).toFixed(2), currency)}
                  </td>
                )}
                <td
                  className={`whitespace-nowrap py-2 pl-3 text-right font-mono font-semibold ${
                    row.remaining < 0 ? "text-red-700" : "text-emerald-700"
                  }`}
                >
                  {formatCurrency(row.remaining.toFixed(2), currency)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-slate-200 font-semibold text-slate-900">
            <tr>
              <td className="sticky left-0 bg-white py-2.5 pr-4">Total</td>
              <td className="py-2.5 pr-3 text-right font-mono">
                {formatCurrency(grandPlanned.toFixed(2), currency)}
              </td>
              {columnTotals.map((colSum, idx) => (
                <td key={`tot-${idx}`} className="whitespace-nowrap px-2 py-2.5 text-right font-mono">
                  {colSum > 0 ? formatCurrency(colSum.toFixed(2), currency) : "—"}
                </td>
              ))}
              <td className="whitespace-nowrap py-2.5 pl-3 text-right font-mono">
                {formatCurrency(grandTotal.toFixed(2), currency)}
              </td>
              {showAverage && (
                <td className="whitespace-nowrap py-2.5 pl-3 text-right font-mono text-slate-700">
                  {formatCurrency(grandAverage.toFixed(2), currency)}
                </td>
              )}
              <td
                className={`whitespace-nowrap py-2.5 pl-3 text-right font-mono ${
                  grandPlanned - grandTotal < 0 ? "text-red-700" : "text-emerald-700"
                }`}
              >
                {formatCurrency((grandPlanned - grandTotal).toFixed(2), currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </CollapsibleCard>
  );
}
