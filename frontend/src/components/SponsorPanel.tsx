"use client";
/**
 * Purpose: Interactive Sponsor / Sponsee permission controls for invite tokens, privacy flags, revocation, and redacted oversight.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/SponsorPanel.test.tsx
 * Invariants: Sponsees control granular boolean read-only sharing flags; sponsors only view server-redacted summaries.
 */

import { useState, type FormEvent } from "react";
import { formatCurrency } from "../lib/format";
import type {
  SponsorInviteCreate,
  SponsorLinkRead,
  SponsorPermissionsUpdate,
  SponsorViewSummary,
  UserRead,
} from "../types/api";
import { CollapsibleCard } from "./CollapsibleCard";

export interface SponsorPanelProps {
  currency: string;
  user: UserRead | null;
  links: SponsorLinkRead[];
  selectedSummary: SponsorViewSummary | null;
  onCreateInvite: (payload: SponsorInviteCreate) => Promise<boolean>;
  onAcceptInvite: (token: string) => Promise<boolean>;
  onUpdatePermissions: (linkId: string, payload: SponsorPermissionsUpdate) => Promise<boolean>;
  onRevokeLink: (linkId: string) => Promise<boolean>;
  onLoadSummary: (sponseeId: string) => Promise<boolean>;
}

export function SponsorPanel({
  currency,
  user,
  links,
  selectedSummary,
  onCreateInvite,
  onAcceptInvite,
  onUpdatePermissions,
  onRevokeLink,
  onLoadSummary,
}: SponsorPanelProps) {
  // Invite creation (sponsee)
  const [expiresInHours, setExpiresInHours] = useState("48");
  const [shareAbstinence, setShareAbstinence] = useState(true);
  const [shareSpending, setShareSpending] = useState(false);
  const [shareTriggers, setShareTriggers] = useState(false);
  const [sharePrg, setSharePrg] = useState(false);

  // Accept invite (sponsor)
  const [acceptToken, setAcceptToken] = useState("");

  const isAuthenticated = Boolean(user);

  async function handleCreate(e: FormEvent): Promise<void> {
    e.preventDefault();
    await onCreateInvite({
      expires_in_hours: Number(expiresInHours) || 48,
      share_abstinence: shareAbstinence,
      share_spending_summary: shareSpending,
      share_triggers: shareTriggers,
      share_prg: sharePrg,
    });
  }

  async function handleAccept(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!acceptToken.trim()) return;
    const ok = await onAcceptInvite(acceptToken.trim());
    if (ok) {
      setAcceptToken("");
    }
  }

  return (
    <div data-component="sponsor-panel" className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CollapsibleCard
          cardId="sponsor-create-invite"
          headingAs="h3"
          title="Create Sponsor Invite (As Sponsee)"
          dataHelpTitle="Create Sponsor Invite (As Sponsee)"
          dataHelp="Generate a time-limited invite token (1–168 hours) and choose exactly which read-only summaries your sponsor may view. Raw merchants, paychecks, and private notes always remain hidden."
        >
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
          <label className="block text-xs font-medium text-slate-700">
            Token Expiry (hours, 1–168)
            <input
              aria-label="Invite Expiry Hours"
              type="number"
              min="1"
              max="168"
              value={expiresInHours}
              onChange={(e) => setExpiresInHours(e.target.value)}
              className="mt-1 w-32 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </label>
          <div
            data-help-title="Privacy Sharing Flags"
            data-help="Toggle each read-only summary independently before or after creating an invite: Abstinence Streaks, Redacted Spending Summary, Trigger Trends, and PRG Solvency."
            className="grid grid-cols-2 gap-2 text-xs text-slate-700"
          >
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={shareAbstinence}
                onChange={(e) => setShareAbstinence(e.target.checked)}
              />
              Share Abstinence Streaks
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={shareSpending}
                onChange={(e) => setShareSpending(e.target.checked)}
              />
              Share Redacted Spending
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={shareTriggers}
                onChange={(e) => setShareTriggers(e.target.checked)}
              />
              Share Trigger Trends
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={sharePrg}
                onChange={(e) => setSharePrg(e.target.checked)}
              />
              Share PRG Solvency
            </label>
          </div>
          <button
            type="submit"
            disabled={!isAuthenticated}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Generate Invite Token
          </button>
        </form>
        </CollapsibleCard>

        <CollapsibleCard
          cardId="sponsor-accept-invite"
          headingAs="h3"
          title="Accept Sponsee Invite (As Sponsor)"
          dataHelpTitle="Accept Sponsee Invite (As Sponsor)"
          dataHelp="Paste an invite token from a sponsee to activate read-only oversight. You can only view the redacted sections they explicitly enabled."
        >
          <form onSubmit={(e) => void handleAccept(e)} className="space-y-3">
          <input
            aria-label="Sponsor Invite Token"
            type="text"
            required
            placeholder="Paste invite token..."
            value={acceptToken}
            onChange={(e) => setAcceptToken(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm"
          />
          <button
            type="submit"
            disabled={!isAuthenticated}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            Accept Invite
          </button>
        </form>
        </CollapsibleCard>
      </div>

      {links.length > 0 && (
        <CollapsibleCard
          cardId="sponsor-links-list"
          headingAs="h3"
          title={`Sponsor & Sponsee Links (${links.length})`}
          bodyClassName="space-y-3"
        >
          <ul className="divide-y divide-slate-100">
            {links.map((link) => {
              const isSponsee = user?.id === link.sponsee_id;
              const isSponsor = user?.id === link.sponsor_id;
              return (
                <li key={link.id} className="space-y-2 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-900">
                        {isSponsee ? "Your Sponsee Share" : "Sponsored Member"}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          link.status === "active"
                            ? "bg-emerald-50 text-emerald-700"
                            : link.status === "pending"
                              ? "bg-amber-50 text-amber-700"
                              : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {link.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {isSponsor && link.status === "active" && (
                        <button
                          type="button"
                          onClick={() => void onLoadSummary(link.sponsee_id)}
                          className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                        >
                          View Redacted Summary
                        </button>
                      )}
                      {link.status !== "revoked" && (
                        <button
                          type="button"
                          onClick={() => void onRevokeLink(link.id)}
                          className="rounded-md border border-red-200 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>

                  {link.invite_token && link.status === "pending" && (
                    <p className="rounded bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-700">
                      Invite Token: <strong data-testid="invite-token">{link.invite_token}</strong>
                    </p>
                  )}

                  {isSponsee && link.status !== "revoked" && (
                    <div className="flex flex-wrap gap-4 text-xs text-slate-700">
                      {(
                        [
                          ["share_abstinence", "Abstinence"],
                          ["share_spending_summary", "Spending Summary"],
                          ["share_triggers", "Triggers"],
                          ["share_prg", "PRG"],
                        ] as const
                      ).map(([flag, label]) => (
                        <label key={flag} className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={link[flag]}
                            onChange={(e) =>
                              void onUpdatePermissions(link.id, { [flag]: e.target.checked })
                            }
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </CollapsibleCard>
      )}

      {selectedSummary && (
        <CollapsibleCard
          cardId="sponsor-redacted-view"
          headingAs="h3"
          className="border-indigo-200 sm:p-6"
          bodyClassName="space-y-4"
          title={`Redacted Sponsor View — ${selectedSummary.sponsee_display_name} (${selectedSummary.month_year})`}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {selectedSummary.abstinence && (
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="font-semibold text-slate-900">Abstinence Streaks</p>
                <p className="mt-1 text-xs text-slate-700">
                  Current: {selectedSummary.abstinence.current_streak_days} days • Longest:{" "}
                  {selectedSummary.abstinence.longest_streak_days} days
                </p>
              </div>
            )}
            {selectedSummary.spending_summary && (
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="font-semibold text-slate-900">Redacted Spending Summary</p>
                <p className="mt-1 text-xs text-slate-700">
                  Income:{" "}
                  {formatCurrency(selectedSummary.spending_summary.effective_monthly_income, currency)}{" "}
                  • Surplus:{" "}
                  {formatCurrency(selectedSummary.spending_summary.unallocated_surplus, currency)}
                </p>
              </div>
            )}
            {selectedSummary.trigger_patterns && (
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="font-semibold text-slate-900">Trigger Trends</p>
                <p className="mt-1 text-xs text-slate-700">
                  Total: {selectedSummary.trigger_patterns.total_triggers} • Avg Intensity:{" "}
                  {selectedSummary.trigger_patterns.average_urge_intensity}/10
                </p>
              </div>
            )}
            {selectedSummary.prg_solvency && (
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="font-semibold text-slate-900">PRG Solvency</p>
                <p className="mt-1 text-xs text-slate-700">
                  Debt: {formatCurrency(selectedSummary.prg_solvency.total_debt_balance, currency)}{" "}
                  • Margin:{" "}
                  {formatCurrency(selectedSummary.prg_solvency.net_monthly_margin, currency)}
                </p>
              </div>
            )}
          </div>
          {selectedSummary.prg_markdown && (
            <pre className="overflow-x-auto rounded-lg bg-slate-950 p-4 text-xs text-slate-100">
              {selectedSummary.prg_markdown}
            </pre>
          )}
        </CollapsibleCard>
      )}
    </div>
  );
}
