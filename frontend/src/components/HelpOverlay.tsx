"use client";
/**
 * Purpose: Provide a per-page '?' interactive help button and floating hover/tap tooltip popup for data-help elements.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/HelpOverlay.test.tsx
 * Invariants: Only intercepts mouseover/focus when active; clamps popup coordinates inside viewport; zero layout shift.
 */

import { useEffect, useState } from "react";

export interface HelpButtonProps {
  active: boolean;
  pageTitle: string;
  pageSummary: string;
  onToggle: () => void;
}

interface ActiveTip {
  title: string;
  body: string;
  x: number;
  y: number;
}

export function HelpButton({ active, pageTitle, pageSummary, onToggle }: HelpButtonProps) {
  const [buttonHovered, setButtonHovered] = useState(false);

  return (
    <div data-component="help-button" className="relative inline-flex items-center gap-2">
      {active && (
        <span className="hidden rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 sm:inline-block">
          Hover or tap highlighted areas
        </span>
      )}
      <button
        type="button"
        aria-label="Toggle interactive help"
        aria-pressed={active}
        onClick={onToggle}
        onMouseEnter={() => setButtonHovered(true)}
        onMouseLeave={() => setButtonHovered(false)}
        className={`flex h-8 w-8 items-center justify-center rounded-full border text-sm font-bold transition ${
          active
            ? "border-transparent bg-slate-900 text-white shadow-sm ring-2 ring-slate-400"
            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
        }`}
      >
        ?
      </button>

      {buttonHovered && !active && (
        <div
          role="tooltip"
          className="pointer-events-none absolute right-0 top-10 z-50 w-64 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-lg"
        >
          <p className="font-semibold text-slate-900">{pageTitle} Help</p>
          <p className="mt-1 leading-relaxed text-slate-600">{pageSummary}</p>
          <p className="mt-1.5 text-[11px] font-medium text-indigo-700">
            Click ? to hover any field or card for details.
          </p>
        </div>
      )}
    </div>
  );
}

export interface HelpOverlayProps {
  active: boolean;
  onClose: () => void;
}

export function HelpOverlay({ active, onClose }: HelpOverlayProps) {
  const [tip, setTip] = useState<ActiveTip | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (active) {
      document.documentElement.setAttribute("data-help-active", "true");
    } else {
      document.documentElement.removeAttribute("data-help-active");
      setTip(null);
    }
    return () => {
      document.documentElement.removeAttribute("data-help-active");
    };
  }, [active]);

  useEffect(() => {
    if (!active || typeof document === "undefined") return;

    function resolveTip(target: EventTarget | null, clientX?: number, clientY?: number): void {
      if (!(target instanceof Element)) return;
      const host = target.closest("[data-help]");
      if (!host) {
        return;
      }
      const body = host.getAttribute("data-help");
      if (!body) return;
      const title = host.getAttribute("data-help-title") || "Field Help";
      const rect = host.getBoundingClientRect();
      const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
      const vh = typeof window !== "undefined" ? window.innerHeight : 768;
      const popupW = 300;
      const popupH = 130;

      const rawX = clientX !== undefined ? clientX + 14 : rect.left;
      const rawY = clientY !== undefined ? clientY + 18 : rect.bottom + 8;
      const clampedX = Math.max(12, Math.min(rawX, vw - popupW - 12));
      const clampedY = Math.max(12, Math.min(rawY, vh - popupH - 12));
      setTip({ title, body, x: clampedX, y: clampedY });
    }

    function handleMouseOver(e: MouseEvent): void {
      const target = e.target;
      if (target instanceof Element && !target.closest("[data-help]")) {
        setTip(null);
        return;
      }
      resolveTip(target, e.clientX, e.clientY);
    }

    function handleFocusIn(e: FocusEvent): void {
      resolveTip(e.target);
    }

    function handleKeyDown(e: KeyboardEvent): void {
      if (e.key === "Escape") {
        onClose();
      }
    }

    document.addEventListener("mouseover", handleMouseOver);
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mouseover", handleMouseOver);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [active, onClose]);

  if (!active || !tip) {
    return null;
  }

  return (
    <div
      data-component="help-overlay"
      role="tooltip"
      style={{ left: `${tip.x}px`, top: `${tip.y}px` }}
      className="pointer-events-none fixed z-[70] w-[300px] max-w-[calc(100vw-24px)] rounded-xl border border-slate-300 bg-white p-3.5 text-xs shadow-xl ring-1 ring-slate-200"
    >
      <p className="font-semibold text-slate-900">{tip.title}</p>
      <p className="mt-1 leading-relaxed text-slate-600">{tip.body}</p>
    </div>
  );
}
