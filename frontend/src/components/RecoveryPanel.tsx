"use client";
/**
 * Purpose: Interactive Recovery Suite panel for daily zero-debting check-ins, streak calendars, and behavioral trigger analytics.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/RecoveryPanel.test.tsx
 * Invariants: Keeps behavioral recovery decoupled from financial ledger calculations; communicates strictly via props/callbacks.
 */

import { useState, type FormEvent } from "react";
import { formatCurrency } from "../lib/format";
import type {
  StreakSummary,
  TriggerLogCreate,
  TriggerLogRead,
  TriggerLogUpdate,
  TriggerPatternSummary,
} from "../types/api";
import { CollapsibleCard } from "./CollapsibleCard";

export interface RecoveryPanelProps {
  currency: string;
  isAuthenticated: boolean;
  streaks: StreakSummary | null;
  triggers: TriggerLogRead[];
  triggerSummary: TriggerPatternSummary | null;
  windowDays: number;
  onWindowDaysChange: (days: number) => Promise<void>;
  onSubmitCheckin: (isAbstinent: boolean, reflectionNote: string) => Promise<boolean>;
  onLogTrigger: (payload: TriggerLogCreate) => Promise<boolean>;
  onUpdateTrigger?: (triggerId: string, payload: TriggerLogUpdate) => Promise<boolean>;
  onDeleteTrigger?: (triggerId: string) => Promise<boolean>;
}

const PRESET_EMOTIONS = ["stress", "anxiety", "loneliness", "boredom", "fatigue", "celebration"];

export function RecoveryPanel({
  currency,
  isAuthenticated,
  streaks,
  triggers,
  triggerSummary,
  windowDays,
  onWindowDaysChange,
  onSubmitCheckin,
  onLogTrigger,
  onUpdateTrigger,
  onDeleteTrigger,
}: RecoveryPanelProps) {
  // Daily check-in
  const [isAbstinent, setIsAbstinent] = useState(true);
  const [reflectionNote, setReflectionNote] = useState(
    "One day at a time without incurring unsecured debt.",
  );

  // Trigger logger
  const [urgeIntensity, setUrgeIntensity] = useState(6);
  const [selectedEmotions, setSelectedEmotions] = useState<string[]>(["stress"]);
  const [customEmotion, setCustomEmotion] = useState("");
  const [situation, setSituation] = useState("");
  const [spentMoney, setSpentMoney] = useState(false);
  const [spentAmount, setSpentAmount] = useState("");
  const [alternativeAction, setAlternativeAction] = useState("");
  const [editingTriggerId, setEditingTriggerId] = useState<string | null>(null);
  const [triggerEditDraft, setTriggerEditDraft] = useState<{
    urge_intensity: number;
    emotionsText: string;
    situation: string;
    alternative_action: string;
    spent_money: boolean;
    amount: string;
  } | null>(null);

  function toggleEmotion(emotion: string): void {
    setSelectedEmotions((prev) =>
      prev.includes(emotion) ? prev.filter((item) => item !== emotion) : [...prev, emotion],
    );
  }

  async function handleCheckin(e: FormEvent): Promise<void> {
    e.preventDefault();
    await onSubmitCheckin(isAbstinent, reflectionNote.trim());
  }

  async function handleTriggerSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const extras = customEmotion
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const emotions = Array.from(new Set([...selectedEmotions, ...extras]));
    if (emotions.length === 0) return;

    const ok = await onLogTrigger({
      urge_intensity: urgeIntensity,
      emotions,
      situation: situation.trim(),
      spent_money: spentMoney,
      amount: spentMoney && spentAmount ? spentAmount : null,
      alternative_action: alternativeAction.trim(),
    });
    if (ok) {
      setSituation("");
      setSpentMoney(false);
      setSpentAmount("");
      setAlternativeAction("");
      setCustomEmotion("");
    }
  }

  const monthSummary = streaks?.month_summary;
  const monthProgressPct =
    monthSummary && monthSummary.days_in_month > 0
      ? Math.round((monthSummary.abstinent_days / monthSummary.days_in_month) * 100)
      : 0;

  return (
    <div data-component="recovery-panel" className="space-y-6">
      <CollapsibleCard
        cardId="recovery-daily-commitment"
        className="sm:p-6"
        title="Daily Zero-Debting Commitment"
        titleClassName="text-lg font-semibold text-slate-900"
        dataHelpTitle="Daily Zero-Debting Commitment"
        dataHelp="Record one day at a time without incurring new unsecured debt. Choosing Abstinent increments your streak; choosing Lapse resets the current streak while keeping your history and reflection."
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <p className="text-sm text-slate-600">
            Current streak: <strong>{streaks?.current_streak_days ?? 0} days</strong> • Longest
            streak: <strong>{streaks?.longest_streak_days ?? 0} days</strong>
            {streaks?.checked_in_today && (
              <span className="ml-2 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                Checked in today
              </span>
            )}
          </p>
          {monthSummary && (
            <div
              data-help-title="Monthly Abstinence Progress"
              data-help="Tracks abstinent days vs lapse days checked in during the selected month."
              className="w-full max-w-xs text-xs text-slate-600"
            >
              <div className="flex justify-between">
                <span>Month ({monthSummary.month_year})</span>
                <span>
                  {monthSummary.abstinent_days} abstinent / {monthSummary.lapse_days} lapse (
                  {monthSummary.checked_in_days}/{monthSummary.days_in_month} days)
                </span>
              </div>
              <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-emerald-600"
                  style={{ width: `${monthProgressPct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <form onSubmit={(e) => void handleCheckin(e)} className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="abstinence"
                checked={isAbstinent}
                onChange={() => setIsAbstinent(true)}
              />
              Abstinent (no new unsecured debt today)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="abstinence"
                checked={!isAbstinent}
                onChange={() => setIsAbstinent(false)}
              />
              Lapse (reset streak &amp; reflect)
            </label>
          </div>
          <textarea
            aria-label="Daily Reflection Note"
            rows={2}
            value={reflectionNote}
            onChange={(e) => setReflectionNote(e.target.value)}
            placeholder="Gratitude, pressure points, or clarity notes..."
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={!isAuthenticated}
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            Log Today&apos;s Abstinence Check-In
          </button>
        </form>
      </CollapsibleCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <CollapsibleCard
          cardId="recovery-log-trigger"
          headingAs="h3"
          title="Log Behavioral Spending Trigger"
          dataHelpTitle="Behavioral Spending Trigger"
          dataHelp="Capture urge intensity (1–10), emotions, situation, and any healthy alternative action you took. Trigger logs stay separate from your financial ledger."
        >
          <form onSubmit={(e) => void handleTriggerSubmit(e)} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Urge Intensity: <strong>{urgeIntensity} / 10</strong>
              <input
                aria-label="Urge Intensity"
                type="range"
                min="1"
                max="10"
                value={urgeIntensity}
                onChange={(e) => setUrgeIntensity(Number(e.target.value))}
                className="mt-1 block w-full"
              />
            </label>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-700">Emotions</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {PRESET_EMOTIONS.map((emotion) => {
                const active = selectedEmotions.includes(emotion);
                return (
                  <button
                    key={emotion}
                    type="button"
                    onClick={() => toggleEmotion(emotion)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? "bg-slate-900 text-white"
                        : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {emotion}
                  </button>
                );
              })}
            </div>
            <input
              aria-label="Additional Emotions"
              type="text"
              placeholder="Other emotions (comma-separated)"
              value={customEmotion}
              onChange={(e) => setCustomEmotion(e.target.value)}
              className="mt-2 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <input
            aria-label="Trigger Situation"
            type="text"
            placeholder="Situation (e.g., late-night browsing after work)"
            value={situation}
            onChange={(e) => setSituation(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            aria-label="Alternative Action Taken"
            type="text"
            placeholder="Alternative healthy action (e.g., called sponsor, took a walk)"
            value={alternativeAction}
            onChange={(e) => setAlternativeAction(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={spentMoney}
                onChange={(e) => setSpentMoney(e.target.checked)}
              />
              Spent money during trigger
            </label>
            {spentMoney && (
              <input
                aria-label="Trigger Spent Amount"
                type="number"
                step="any"
                min="0"
                placeholder="Amount ($)"
                value={spentAmount}
                onChange={(e) => setSpentAmount(e.target.value)}
                className="w-32 rounded-md border border-slate-300 px-2 py-1 text-sm"
              />
            )}
          </div>

          <button
            type="submit"
            disabled={!isAuthenticated}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Record Trigger Event
          </button>
        </form>
        </CollapsibleCard>

        <CollapsibleCard
          cardId="recovery-trigger-analytics"
          headingAs="h3"
          title="Trigger Pattern Analytics"
          dataHelpTitle="Trigger Pattern Analytics"
          dataHelp="Summarizes your most frequent trigger emotions, average urge intensity, and Urge → Spend conversion rate (% of triggers where spending occurred) over 7, 30, or 90 days."
          bodyClassName="space-y-4"
          headerActions={
            <select
              aria-label="Trigger Analytics Window"
              value={windowDays}
              onChange={(e) => void onWindowDaysChange(Number(e.target.value))}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
          }
        >

          {triggerSummary && (
            <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
              <div>
                <p className="text-slate-500">Total Triggers</p>
                <p className="mt-0.5 text-lg font-bold text-slate-900">
                  {triggerSummary.total_triggers}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Urge → Spend</p>
                <p className="mt-0.5 text-lg font-bold text-slate-900">
                  {(Number(triggerSummary.urge_to_spend_conversion_rate) * 100).toFixed(0)}%
                </p>
              </div>
              <div>
                <p className="text-slate-500">Avg Intensity</p>
                <p className="mt-0.5 text-lg font-bold text-slate-900">
                  {triggerSummary.average_urge_intensity}/10
                </p>
              </div>
            </div>
          )}

          {(triggerSummary?.top_emotions ?? []).length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {triggerSummary?.top_emotions.map((item) => (
                <span
                  key={item.emotion}
                  className="rounded-full bg-indigo-50 px-2.5 py-1 font-medium text-indigo-700"
                >
                  {item.emotion}: {item.count}
                </span>
              ))}
            </div>
          )}

          {triggers.length > 0 && (
            <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto text-sm">
              {triggers.slice(0, 12).map((t) => {
                const isEditing = editingTriggerId === t.id && triggerEditDraft !== null;
                if (isEditing) {
                  return (
                    <li key={t.id} className="space-y-2 rounded-lg bg-slate-50 p-2.5 my-1 text-xs">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          aria-label="Edit trigger intensity"
                          type="number"
                          min="1"
                          max="10"
                          value={triggerEditDraft.urge_intensity}
                          onChange={(e) =>
                            setTriggerEditDraft({
                              ...triggerEditDraft,
                              urge_intensity: Number(e.target.value) || 1,
                            })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1"
                        />
                        <input
                          aria-label="Edit trigger emotions"
                          type="text"
                          value={triggerEditDraft.emotionsText}
                          onChange={(e) =>
                            setTriggerEditDraft({
                              ...triggerEditDraft,
                              emotionsText: e.target.value,
                            })
                          }
                          className="rounded border border-slate-300 bg-white px-2 py-1"
                        />
                      </div>
                      <input
                        aria-label="Edit trigger situation"
                        type="text"
                        placeholder="Situation"
                        value={triggerEditDraft.situation}
                        onChange={(e) =>
                          setTriggerEditDraft({ ...triggerEditDraft, situation: e.target.value })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <input
                        aria-label="Edit trigger alternative action"
                        type="text"
                        placeholder="Alternative action"
                        value={triggerEditDraft.alternative_action}
                        onChange={(e) =>
                          setTriggerEditDraft({
                            ...triggerEditDraft,
                            alternative_action: e.target.value,
                          })
                        }
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={triggerEditDraft.spent_money}
                            onChange={(e) =>
                              setTriggerEditDraft({
                                ...triggerEditDraft,
                                spent_money: e.target.checked,
                              })
                            }
                          />
                          Spent money
                        </label>
                        {triggerEditDraft.spent_money && (
                          <input
                            aria-label="Edit trigger amount"
                            type="number"
                            step="any"
                            min="0"
                            value={triggerEditDraft.amount}
                            onChange={(e) =>
                              setTriggerEditDraft({ ...triggerEditDraft, amount: e.target.value })
                            }
                            className="w-24 rounded border border-slate-300 bg-white px-2 py-1"
                          />
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            if (!onUpdateTrigger) return;
                            const emotions = triggerEditDraft.emotionsText
                              .split(",")
                              .map((s) => s.trim().toLowerCase())
                              .filter(Boolean);
                            if (emotions.length === 0) return;
                            const ok = await onUpdateTrigger(t.id, {
                              urge_intensity: triggerEditDraft.urge_intensity,
                              emotions,
                              situation: triggerEditDraft.situation.trim(),
                              alternative_action: triggerEditDraft.alternative_action.trim(),
                              spent_money: triggerEditDraft.spent_money,
                              amount:
                                triggerEditDraft.spent_money && triggerEditDraft.amount
                                  ? triggerEditDraft.amount
                                  : null,
                            });
                            if (ok) {
                              setEditingTriggerId(null);
                              setTriggerEditDraft(null);
                            }
                          }}
                          className="rounded bg-slate-900 px-2.5 py-1 font-medium text-white"
                        >
                          Save Trigger
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTriggerId(null);
                            setTriggerEditDraft(null);
                          }}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    </li>
                  );
                }
                return (
                  <li key={t.id} className="py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800">
                        Intensity {t.urge_intensity}/10 • {t.emotions.join(", ")}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className={t.spent_money ? "text-red-700" : "text-emerald-700"}>
                          {t.spent_money
                            ? `Spent ${t.amount ? formatCurrency(t.amount, currency) : ""}`
                            : "Abstained"}
                        </span>
                        {onUpdateTrigger && (
                          <button
                            type="button"
                            disabled={!isAuthenticated}
                            onClick={() => {
                              setEditingTriggerId(t.id);
                              setTriggerEditDraft({
                                urge_intensity: t.urge_intensity,
                                emotionsText: t.emotions.join(", "),
                                situation: t.situation,
                                alternative_action: t.alternative_action,
                                spent_money: t.spent_money,
                                amount: t.amount ?? "",
                              });
                            }}
                            className="rounded border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-50"
                          >
                            Edit
                          </button>
                        )}
                        {onDeleteTrigger && (
                          <button
                            type="button"
                            disabled={!isAuthenticated}
                            onClick={() => void onDeleteTrigger(t.id)}
                            className="rounded border border-red-200 px-2 py-0.5 text-red-700 hover:bg-red-50"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                    {t.situation && <p className="mt-0.5 text-xs text-slate-600">{t.situation}</p>}
                    {t.alternative_action && (
                      <p className="text-xs text-emerald-700">Action: {t.alternative_action}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CollapsibleCard>
      </div>
    </div>
  );
}
