"use client";
/**
 * Purpose: Reusable theme-aware AJAX autocomplete input with debounced server search, local fallback, and keyboard navigation.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/AutocompleteInput.test.tsx
 * Invariants: Guards against stale out-of-order AJAX responses; never submits parent forms when pressing Enter to choose a suggestion.
 */

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { SuggestionItem } from "../types/api";

export interface AutocompleteInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  onFetchSuggestions?: (query: string) => Promise<SuggestionItem[]>;
  onSelectSuggestion?: (item: SuggestionItem) => void;
  localSuggestions?: string[];
  "aria-label"?: string;
  id?: string;
  name?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  wrapperClassName?: string;
  debounceMs?: number;
}

export function AutocompleteInput({
  value,
  onChange,
  onFetchSuggestions,
  onSelectSuggestion,
  localSuggestions = [],
  "aria-label": ariaLabel,
  id,
  name,
  placeholder,
  required,
  disabled,
  className = "rounded-md border border-slate-300 px-3 py-2 text-sm",
  wrapperClassName = "",
  debounceMs = 140,
}: AutocompleteInputProps) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [remoteItems, setRemoteItems] = useState<SuggestionItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevValueRef = useRef(value);
  const reqSeqRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const hasFetchedForOpenRef = useRef(false);

  // Close dropdown automatically when parent form resets a non-empty value to "" while input isn't focused
  useEffect(() => {
    const wasNonEmpty = prevValueRef.current.length > 0;
    prevValueRef.current = value;
    if (wasNonEmpty && value === "" && open && document.activeElement !== inputRef.current) {
      setOpen(false);
      setActiveIndex(-1);
      hasFetchedForOpenRef.current = false;
    }
  }, [value, open]);

  const runFetch = (query: string) => {
    if (!onFetchSuggestions) return;
    const seq = ++reqSeqRef.current;
    setLoading(true);
    void onFetchSuggestions(query)
      .then((items) => {
        if (seq !== reqSeqRef.current) return;
        setRemoteItems(Array.isArray(items) ? items : []);
      })
      .catch(() => {
        if (seq !== reqSeqRef.current) return;
        setRemoteItems([]);
      })
      .finally(() => {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      });
  };

  useEffect(() => {
    if (!open || !onFetchSuggestions) return;
    if (!hasFetchedForOpenRef.current) {
      hasFetchedForOpenRef.current = true;
      runFetch(value);
      return;
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      runFetch(value);
    }, debounceMs);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, open, onFetchSuggestions, debounceMs]);

  const mergedItems = useMemo<SuggestionItem[]>(() => {
    const q = value.trim().toLowerCase();
    const seenPairs = new Set<string>();
    const seenValues = new Set<string>();
    const out: SuggestionItem[] = [];

    for (const item of remoteItems) {
      const cleaned = item.value.trim();
      if (!cleaned) continue;
      const valKey = cleaned.toLowerCase();
      const hintKey = (item.hint ?? "").trim().toLowerCase();
      const pairKey = `${valKey}\0${hintKey}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      seenValues.add(valKey);
      out.push({ ...item, value: cleaned });
    }

    for (const raw of localSuggestions) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      const valKey = cleaned.toLowerCase();
      if (seenValues.has(valKey)) continue;
      if (q && !valKey.includes(q)) continue;
      seenValues.add(valKey);
      out.push({ value: cleaned, count: 1, hint: null });
    }

    return out.slice(0, 15);
  }, [remoteItems, localSuggestions, value]);

  function selectItem(item: SuggestionItem): void {
    onChange(item.value);
    onSelectSuggestion?.(item);
    setOpen(false);
    setActiveIndex(-1);
    hasFetchedForOpenRef.current = false;
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>): void {
    if (e.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(0);
      } else if (mergedItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % mergedItems.length);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      if (!open || mergedItems.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? mergedItems.length - 1 : prev - 1));
      return;
    }
    if (e.key === "Enter" && open && activeIndex >= 0 && mergedItems[activeIndex]) {
      e.preventDefault();
      selectItem(mergedItems[activeIndex]!);
    }
  }

  const inputClass = className.includes("w-full") ? className : `w-full ${className}`;
  const showDropdown = open && !disabled && (mergedItems.length > 0 || loading);

  return (
    <div className={`relative ${wrapperClassName}`}>
      <input
        ref={inputRef}
        id={id}
        name={name}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        aria-controls={showDropdown ? listboxId : undefined}
        autoComplete="off"
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onFocus={() => {
          hasFetchedForOpenRef.current = false;
          setOpen(true);
          setActiveIndex(-1);
        }}
        onBlur={() => {
          setOpen(false);
          setActiveIndex(-1);
          hasFetchedForOpenRef.current = false;
        }}
        onChange={(e) => {
          onChange(e.target.value);
          if (!open) setOpen(true);
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
        className={inputClass}
      />

      {showDropdown && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel ? `${ariaLabel} suggestions` : "Suggestions"}
          className="absolute left-0 right-0 top-full z-40 mt-1 max-h-56 overflow-y-auto rounded-md border border-slate-200 bg-white py-1 text-left text-xs shadow-lg"
        >
          {mergedItems.length === 0 && loading ? (
            <li className="px-3 py-1.5 text-slate-500">Searching…</li>
          ) : (
            mergedItems.map((item, idx) => {
              const isActive = idx === activeIndex;
              return (
                <li
                  key={`${item.value.toLowerCase()}-${idx}`}
                  role="option"
                  aria-selected={isActive}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectItem(item);
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 ${
                    isActive ? "bg-slate-100 text-slate-900" : "text-slate-800 hover:bg-slate-50"
                  }`}
                >
                  <span className="truncate font-medium">{item.value}</span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {item.hint && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                        {item.hint}
                      </span>
                    )}
                    {item.count > 1 && (
                      <span className="font-mono text-[10px] text-slate-500">{item.count}×</span>
                    )}
                  </span>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
