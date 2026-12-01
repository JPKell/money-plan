"use client";
/**
 * Purpose: Render an accessible popup dialog for user sign-in and account registration.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/AuthModal.test.tsx
 * Invariants: Remains hidden when closed; never persists plaintext passwords outside controlled input state.
 */

import { useEffect, useState, type FormEvent } from "react";
import type { UserRole } from "../types/api";
import type { AuthModalMode } from "./TopNavbar";

export interface AuthFormValues {
  email: string;
  displayName: string;
  password: string;
  role?: UserRole;
  currency?: string;
}

export interface AuthModalProps {
  isOpen: boolean;
  mode: AuthModalMode;
  isSubmitting: boolean;
  onModeChange: (mode: AuthModalMode) => void;
  onClose: () => void;
  onSubmit: (mode: AuthModalMode, values: AuthFormValues) => void | Promise<void>;
}

export function AuthModal({
  isOpen,
  mode,
  isSubmitting,
  onModeChange,
  onClose,
  onSubmit,
}: AuthModalProps) {
  const [email, setEmail] = useState<string>("");
  const [displayName, setDisplayName] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [role, setRole] = useState<UserRole>("member");
  const [currency, setCurrency] = useState<string>("CAD");

  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        onClose();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void onSubmit(
      mode,
      mode === "register"
        ? { email, displayName, password, role, currency }
        : { email, displayName, password },
    );
  }

  return (
    <div
      data-component="auth-modal"
      data-testid="auth-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-semibold text-slate-900">
              {mode === "login" ? "Sign In" : "Create Account"}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Every record is strictly tenant-isolated to your authenticated account by default.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close authentication dialog"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <span aria-hidden="true" className="text-lg leading-none">
              &times;
            </span>
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Authentication Mode"
          className="mt-4 grid grid-cols-2 rounded-lg bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => onModeChange("login")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
              mode === "login"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            onClick={() => onModeChange("register")}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
              mode === "register"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700">
              Email
            </label>
            <input
              id="auth-email"
              aria-label="Email"
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>

          {mode === "register" && (
            <>
              <div>
                <label
                  htmlFor="auth-display-name"
                  className="block text-xs font-medium text-slate-700"
                >
                  Display Name
                </label>
                <input
                  id="auth-display-name"
                  aria-label="Display Name"
                  type="text"
                  placeholder="Your display name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="auth-role" className="block text-xs font-medium text-slate-700">
                    Role
                  </label>
                  <select
                    id="auth-role"
                    aria-label="Role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
                  >
                    <option value="member">Member</option>
                    <option value="sponsee">Sponsee</option>
                    <option value="sponsor">Sponsor</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="auth-currency"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Base Currency
                  </label>
                  <select
                    id="auth-currency"
                    aria-label="Base Currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
                  >
                    <option value="CAD">CAD</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                  </select>
                </div>
              </div>
            </>
          )}

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700">
              Password
            </label>
            <input
              id="auth-password"
              aria-label="Password"
              type="password"
              required
              minLength={8}
              placeholder="Password (min 8 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-2 w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting
              ? "Please wait..."
              : mode === "login"
                ? "Sign In to Account"
                : "Create Account"}
          </button>
        </form>
      </div>
    </div>
  );
}
