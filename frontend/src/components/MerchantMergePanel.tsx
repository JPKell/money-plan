"use client";
/**
 * Purpose: Interactive Merchant & Payee Merge tool allowing users to spot typos/duplicates and consolidate merchant names across all months.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/MerchantMergePanel.test.tsx
 * Invariants: Uses theme-native surface/border/text classes; computes typo similarity locally with zero external dependencies.
 */

import { useMemo, useState, type FormEvent } from "react";
import type {
  MerchantMergeRequest,
  MerchantMergeResult,
  MerchantSummaryItem,
} from "../types/api";

export interface MerchantMergePanelProps {
  isAuthenticated: boolean;
  onLoadMerchants: () => Promise<MerchantSummaryItem[]>;
  onMergeMerchants: (payload: MerchantMergeRequest) => Promise<MerchantMergeResult | null>;
}

export interface SimilarMerchantGroup {
  suggestedTarget: string;
  members: MerchantSummaryItem[];
}

function normalizeForCompare(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j]!;
  }
  return prev[b.length]!;
}

function areSimilarNames(a: string, b: string): boolean {
  const na = normalizeForCompare(a);
  const nb = normalizeForCompare(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const maxLen = Math.max(na.length, nb.length);
  if (maxLen < 4) return false;
  const dist = levenshtein(na, nb);
  return dist <= (maxLen >= 7 ? 2 : 1);
}

/**
 * Group distinct merchant spellings that differ only by case, punctuation, or small typos.
 */
export function findSimilarMerchantGroups(
  merchants: MerchantSummaryItem[],
): SimilarMerchantGroup[] {
  const n = merchants.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r]!;
    let cur = x;
    while (parent[cur] !== r) {
      const nxt = parent[cur]!;
      parent[cur] = r;
      cur = nxt;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (areSimilarNames(merchants[i]!.name, merchants[j]!.name)) {
        union(i, j);
      }
    }
  }

  const buckets = new Map<number, MerchantSummaryItem[]>();
  for (let i = 0; i < n; i += 1) {
    const root = find(i);
    const list = buckets.get(root) ?? [];
    list.push(merchants[i]!);
    buckets.set(root, list);
  }

  const groups: SimilarMerchantGroup[] = [];
  for (const members of buckets.values()) {
    if (members.length < 2) continue;
    const sorted = [...members].sort(
      (a, b) =>
        b.transaction_count +
        b.recurring_count -
        (a.transaction_count + a.recurring_count) || a.name.localeCompare(b.name),
    );
    groups.push({
      suggestedTarget: sorted[0]!.name,
      members: sorted,
    });
  }
  return groups.sort((a, b) => b.members.length - a.members.length);
}

export function MerchantMergePanel({
  isAuthenticated,
  onLoadMerchants,
  onMergeMerchants,
}: MerchantMergePanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [merchants, setMerchants] = useState<MerchantSummaryItem[]>([]);
  const [search, setSearch] = useState("");
  const [selectedNames, setSelectedNames] = useState<string[]>([]);
  const [targetName, setTargetName] = useState("");
  const [includeRecurring, setIncludeRecurring] = useState(true);

  async function refreshMerchants(): Promise<void> {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const items = await onLoadMerchants();
      setMerchants(items);
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleExpand(): Promise<void> {
    const next = !expanded;
    setExpanded(next);
    if (next) {
      await refreshMerchants();
    }
  }

  const similarGroups = useMemo(() => findSimilarMerchantGroups(merchants), [merchants]);

  const filteredMerchants = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return merchants;
    return merchants.filter((m) => {
      if (m.name.toLowerCase().includes(q)) return true;
      const cats = m.categories && m.categories.length > 0 ? m.categories : m.last_category ? [m.last_category] : [];
      return cats.some((c) => c.toLowerCase().includes(q));
    });
  }, [merchants, search]);

  function toggleName(name: string): void {
    setSelectedNames((prev) => {
      const exists = prev.includes(name);
      const next = exists ? prev.filter((n) => n !== name) : [...prev, name];
      if (!targetName.trim() && next.length > 0) {
        // Default target to the highest-usage selected spelling
        const best = merchants
          .filter((m) => next.includes(m.name))
          .sort(
            (a, b) =>
              b.transaction_count +
              b.recurring_count -
              (a.transaction_count + a.recurring_count),
          )[0];
        if (best) setTargetName(best.name);
      }
      return next;
    });
  }

  function applySimilarGroup(group: SimilarMerchantGroup): void {
    setTargetName(group.suggestedTarget);
    setSelectedNames(
      group.members.filter((m) => m.name !== group.suggestedTarget).map((m) => m.name),
    );
  }

  const effectiveSources = useMemo(() => {
    const cleanTarget = targetName.trim();
    return selectedNames.filter((n) => n.trim() && n.trim() !== cleanTarget);
  }, [selectedNames, targetName]);

  const affectedTxCount = useMemo(
    () =>
      merchants
        .filter((m) => effectiveSources.includes(m.name))
        .reduce((sum, m) => sum + m.transaction_count, 0),
    [merchants, effectiveSources],
  );

  async function handleMerge(e: FormEvent): Promise<void> {
    e.preventDefault();
    const cleanTarget = targetName.trim();
    if (!cleanTarget || effectiveSources.length === 0) return;
    setSubmitting(true);
    try {
      const res = await onMergeMerchants({
        source_names: effectiveSources,
        target_name: cleanTarget,
        include_recurring: includeRecurring,
      });
      if (res) {
        setSelectedNames([]);
        setTargetName("");
        await refreshMerchants();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      data-component="merchant-merge-panel"
      data-help-title="Merge & Clean Up Merchant / Payee Names"
      data-help="Fix typos and combine duplicate payee spellings across all months in one click. Automatically spots similar spellings so your autocomplete and reports stay clean."
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={!isAuthenticated}
          aria-expanded={expanded}
          aria-label={`${expanded ? "Collapse" : "Expand"} Merge / Clean Up Payee Names`}
          onClick={() => void handleToggleExpand()}
          className="group flex min-w-0 flex-1 items-center gap-2 rounded text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-70"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:text-slate-700 ${
              expanded ? "rotate-0" : "-rotate-90"
            }`}
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900">
              Merge / Clean Up Payee Names
            </h3>
            <p className="text-xs text-slate-500">
              Combine duplicate merchant spellings or fix typos across all months.
            </p>
          </div>
        </button>
        <div className="flex items-center gap-2">
          {expanded && (
            <button
              type="button"
              disabled={!isAuthenticated || loading}
              onClick={() => void refreshMerchants()}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {loading ? "Loading…" : "Refresh"}
            </button>
          )}
          <button
            type="button"
            disabled={!isAuthenticated}
            onClick={() => void handleToggleExpand()}
            className="rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
          >
            {expanded ? "Hide Merge Tool" : "Merge / Clean Up Payees"}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-4 border-t border-slate-100 pt-4">
          {/* Auto-detected Possible Duplicates / Typos */}
          {similarGroups.length > 0 && (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-800">
                Possible Typos / Duplicates ({similarGroups.length}) — click to pre-select:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {similarGroups.map((group, idx) => (
                  <button
                    key={group.suggestedTarget + idx}
                    type="button"
                    data-testid={`similar-group-${idx}`}
                    onClick={() => applySimilarGroup(group)}
                    className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 hover:bg-slate-100"
                  >
                    {group.members.map((m) => m.name).join(" ↔ ")}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Filter & Select Payees */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                aria-label="Filter Payees to Merge"
                type="text"
                placeholder="Filter payees by name or category..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full max-w-xs rounded-md border border-slate-300 px-3 py-1.5 text-xs"
              />
              {selectedNames.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedNames([])}
                  className="text-xs font-medium text-slate-600 hover:underline"
                >
                  Clear selection ({selectedNames.length})
                </button>
              )}
            </div>

            {loading ? (
              <p className="text-xs text-slate-500">Loading payees across all months…</p>
            ) : filteredMerchants.length === 0 ? (
              <p className="text-xs text-slate-500">
                {merchants.length === 0
                  ? "No merchant or payee names recorded yet."
                  : "No payees match that filter."}
              </p>
            ) : (
              <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 text-xs">
                {filteredMerchants.map((m) => {
                  const isChecked = selectedNames.includes(m.name);
                  const isTarget = targetName.trim() === m.name;
                  return (
                    <li
                      key={m.name}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    >
                      <label className="flex min-w-0 flex-wrap cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleName(m.name)}
                        />
                        <span className="truncate font-medium text-slate-900">{m.name}</span>
                        {(m.categories && m.categories.length > 0
                          ? m.categories
                          : m.last_category
                            ? [m.last_category]
                            : []
                        ).map((cat) => (
                          <span
                            key={cat}
                            className="rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-600"
                          >
                            {cat}
                          </span>
                        ))}
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-slate-500">
                          {m.transaction_count} tx
                          {m.recurring_count > 0 ? ` · ${m.recurring_count} bill` : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setTargetName(m.name);
                            setSelectedNames((prev) => prev.filter((n) => n !== m.name));
                          }}
                          className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                            isTarget
                              ? "border-slate-900 bg-slate-900 text-white"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {isTarget ? "Target ✓" : "Set as Target"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Merge Action Form */}
          <form
            onSubmit={(e) => void handleMerge(e)}
            className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-700">
                Target Payee Name (corrected spelling) *
                <input
                  aria-label="Target Payee Name"
                  type="text"
                  required
                  placeholder="e.g., Walmart"
                  value={targetName}
                  onChange={(e) => setTargetName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </label>
              <div className="flex flex-col justify-end gap-1.5 text-xs text-slate-600">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeRecurring}
                    onChange={(e) => setIncludeRecurring(e.target.checked)}
                  />
                  Also update matching Recurring Bills on Calendar
                </label>
                {effectiveSources.length > 0 && targetName.trim() && (
                  <p className="text-[11px] text-slate-500">
                    Will rename <strong>{effectiveSources.length}</strong>{" "}
                    {effectiveSources.length === 1 ? "payee" : "payees"} ({affectedTxCount} tx) →{" "}
                    <strong className="text-slate-900">{targetName.trim()}</strong>
                  </p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={
                !isAuthenticated ||
                submitting ||
                effectiveSources.length === 0 ||
                !targetName.trim()
              }
              className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {submitting
                ? "Merging…"
                : `Merge Selected (${effectiveSources.length}) into Target`}
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
