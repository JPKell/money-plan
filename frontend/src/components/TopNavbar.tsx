"use client";
/**
 * Purpose: Render the responsive sticky top navigation bar with brand, mobile menu drawer, theme/mode switcher, month picker, module tabs, and auth controls.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/TopNavbar.test.tsx
 * Invariants: Pure controlled UI component communicating exclusively via props and callbacks; compact height on mobile viewports.
 */

import { useState } from "react";
import { THEMES, type ColorMode, type ThemeId } from "../lib/themes";
import type { UserRead } from "../types/api";

export type AuthModalMode = "login" | "register";

export interface NavTab {
  id: string;
  label: string;
  title?: string;
}

export interface TopNavbarProps {
  tabs: NavTab[];
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  monthYear: string;
  onMonthChange: (monthYear: string) => void;
  theme?: ThemeId;
  colorMode?: ColorMode;
  onThemeChange?: (theme: ThemeId) => void;
  onToggleColorMode?: () => void;
  user: UserRead | null;
  onOpenAuth: (mode: AuthModalMode) => void;
  onOpenSettings?: () => void;
  onSignOut: () => void;
}

export function TopNavbar({
  tabs,
  activeTab,
  onSelectTab,
  monthYear,
  onMonthChange,
  theme = "slate",
  colorMode = "light",
  onThemeChange,
  onToggleColorMode,
  user,
  onOpenAuth,
  onOpenSettings,
  onSignOut,
}: TopNavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header
      data-component="top-navbar"
      className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 shadow-xs backdrop-blur"
    >
      <div className="mx-auto max-w-[86rem] px-3 sm:px-4 lg:px-6">
        {/* Primary Row: Compact single line on mobile, full controls on md+ */}
        <div className="flex items-center justify-between gap-2 py-2.5 sm:py-3">
          <div className="flex min-w-0 items-center gap-2">
            <span
              data-testid="brand-dollar-icon"
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs"
            >
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="12" y1="2" x2="12" y2="22" />
                <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
              </svg>
            </span>
            <span className="truncate text-sm font-bold tracking-tight text-slate-900 sm:text-base lg:text-lg">
              Money Plan
            </span>
          </div>

          {/* Mobile quick controls (Month + Drawer Toggle) */}
          <div className="flex shrink-0 items-center gap-1.5 md:hidden">
            {!user && (
              <button
                type="button"
                onClick={() => onOpenAuth("login")}
                className="rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white"
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              aria-label="Toggle menu and settings"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
            >
              {mobileMenuOpen ? "Close" : "Menu"}
            </button>
          </div>

          {/* Desktop inline controls */}
          <div className="hidden flex-wrap items-center gap-2 md:flex">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <span>Month</span>
              <input
                aria-label="Active Month"
                type="month"
                value={monthYear}
                onChange={(e) => onMonthChange(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-slate-500 focus:outline-none sm:text-sm"
              />
            </label>

            {onThemeChange && (
              <label className="flex items-center gap-1 text-xs font-medium text-slate-600">
                <span className="sr-only">Color Theme</span>
                <select
                  aria-label="Color Theme"
                  value={theme}
                  onChange={(e) => onThemeChange(e.target.value as ThemeId)}
                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
                >
                  {THEMES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {onToggleColorMode && (
              <button
                type="button"
                aria-label={colorMode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                onClick={onToggleColorMode}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 transition hover:bg-slate-50"
              >
                {colorMode === "dark" ? "Light" : "Dark"}
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                  {user.display_name} ({user.role})
                </span>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 sm:text-sm"
                  >
                    Settings
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSignOut}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 sm:text-sm"
                >
                  Sign Out
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenAuth("login")}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition hover:bg-slate-50 sm:text-sm"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth("register")}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 sm:text-sm"
                >
                  Register
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Collapsible mobile settings & account drawer */}
        {mobileMenuOpen && (
          <div
            data-testid="mobile-menu-drawer"
            className="space-y-3 border-t border-slate-100 py-3 md:hidden"
          >
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-medium text-slate-600">
                Active Month
                <input
                  aria-label="Mobile Active Month"
                  type="month"
                  value={monthYear}
                  onChange={(e) => onMonthChange(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                />
              </label>
              {onThemeChange && (
                <label className="text-xs font-medium text-slate-600">
                  Theme
                  <select
                    aria-label="Mobile Color Theme"
                    value={theme}
                    onChange={(e) => onThemeChange(e.target.value as ThemeId)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                  >
                    {THEMES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              {onToggleColorMode && (
                <button
                  type="button"
                  onClick={onToggleColorMode}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
                >
                  Mode: {colorMode === "dark" ? "Dark (Switch to Light)" : "Light (Switch to Dark)"}
                </button>
              )}
              {user ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                    {user.display_name}
                  </span>
                  {onOpenSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenSettings();
                      }}
                      className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                    >
                      Settings
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onSignOut();
                    }}
                    className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    Sign Out
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAuth("register");
                  }}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
                >
                  Create Account
                </button>
              )}
            </div>
          </div>
        )}

        {/* Horizontally scrollable touch-friendly module navigation */}
        <nav
          aria-label="Module Navigation"
          className="flex gap-1 overflow-x-auto border-t border-slate-100 py-1.5"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                title={tab.title}
                aria-current={isActive ? "page" : undefined}
                onClick={() => {
                  setMobileMenuOpen(false);
                  onSelectTab(tab.id);
                }}
                className={`shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium transition sm:text-sm ${
                  isActive
                    ? "bg-slate-900 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
