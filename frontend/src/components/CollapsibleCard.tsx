"use client";
/**
 * Purpose: Provide a reusable accessible collapsible card container with persistent collapsed state across the app.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/CollapsibleCard.test.tsx
 * Invariants: Defaults expanded when no saved preference exists; safely ignores unavailable localStorage; preserves data-help attributes.
 */

import { useEffect, useId, useState, type ReactNode } from "react";

const STORAGE_KEY = "money_plan_collapsed_cards_v1";

function extractLabelText(title: ReactNode, cardId: string): string {
  if (typeof title === "string" || typeof title === "number") {
    return String(title);
  }
  return cardId.replaceAll("-", " ");
}

function readCollapsedPreference(cardId: string): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return typeof parsed[cardId] === "boolean" ? parsed[cardId] : null;
  } catch {
    return null;
  }
}

function writeCollapsedPreference(cardId: string, collapsed: boolean): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage?.getItem(STORAGE_KEY);
    const parsed: Record<string, boolean> = raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    if (collapsed) {
      parsed[cardId] = true;
    } else {
      delete parsed[cardId];
    }
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export interface CollapsibleCardProps {
  /** Stable identifier used to persist collapsed state in localStorage. */
  cardId: string;
  /** Visible heading content rendered inside the toggleable header bar. */
  title: ReactNode;
  /** Optional subtitle displayed below the title when expanded. */
  subtitle?: ReactNode;
  /** Heading element level for semantic structure (defaults to "h2"). */
  headingAs?: "h2" | "h3" | "p";
  /** Optional className override for the heading text. */
  titleClassName?: string;
  /** Optional buttons, badges, or filters placed to the right of the header. */
  headerActions?: ReactNode;
  /** Card body content hidden when collapsed. */
  children: ReactNode;
  /** Outer HTML container tag (defaults to "section"). */
  as?: "section" | "article";
  /** Optional additional classes for the outer card surface. */
  className?: string;
  /** Optional classes for the collapsible body container (e.g. "space-y-4"). */
  bodyClassName?: string;
  /** Optional data-component attribute for styling and test selectors. */
  dataComponent?: string;
  /** Optional HelpOverlay title attribute. */
  dataHelpTitle?: string;
  /** Optional HelpOverlay description attribute. */
  dataHelp?: string;
  /** Initial collapsed state if no persisted user preference exists. */
  defaultCollapsed?: boolean;
  /** Use compact padding suitable for smaller KPI cards. */
  compact?: boolean;
}

export function CollapsibleCard({
  cardId,
  title,
  subtitle,
  headingAs = "h2",
  titleClassName,
  headerActions,
  children,
  as = "section",
  className = "",
  bodyClassName = "",
  dataComponent,
  dataHelpTitle,
  dataHelp,
  defaultCollapsed = false,
  compact = false,
}: CollapsibleCardProps) {
  const [collapsed, setCollapsed] = useState<boolean>(defaultCollapsed);
  const bodyId = useId();

  useEffect(() => {
    const saved = readCollapsedPreference(cardId);
    if (saved !== null) {
      setCollapsed(saved);
    }
  }, [cardId]);

  function handleToggle(): void {
    setCollapsed((prev) => {
      const next = !prev;
      writeCollapsedPreference(cardId, next);
      return next;
    });
  }

  const Container = as;
  const Heading = headingAs;
  const defaultTitleClass =
    headingAs === "p"
      ? "text-[11px] font-medium uppercase tracking-wide text-slate-500"
      : headingAs === "h3"
        ? "text-base font-semibold text-slate-900"
        : "text-base font-semibold text-slate-900";
  const resolvedTitleClass = titleClassName ?? defaultTitleClass;
  const paddingClass = compact ? "p-4 sm:p-5" : "p-5";
  const bodyGapClass = compact ? "mt-1.5" : "mt-4";

  return (
    <Container
      data-component={dataComponent}
      data-card-id={cardId}
      data-collapsed={collapsed ? "true" : "false"}
      data-help-title={dataHelpTitle}
      data-help={dataHelp}
      className={`rounded-xl border border-slate-200 bg-white ${paddingClass} shadow-sm ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleToggle}
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${extractLabelText(title, cardId)}`}
          className="group flex min-w-0 flex-1 items-center gap-2 rounded text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:text-slate-700 ${
              collapsed ? "-rotate-90" : "rotate-0"
            }`}
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
          <div className="min-w-0">
            <Heading className={resolvedTitleClass}>{title}</Heading>
            {subtitle && !collapsed && (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            )}
          </div>
        </button>
        {headerActions && <div className="flex flex-wrap items-center gap-2">{headerActions}</div>}
      </div>

      {!collapsed && (
        <div id={bodyId} className={`${bodyGapClass} ${bodyClassName}`.trim()}>
          {children}
        </div>
      )}
    </Container>
  );
}
