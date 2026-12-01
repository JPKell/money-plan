"use client";
/**
 * Purpose: Render a per-account persistent free-form notepad page with debounced auto-save, manual save, and TXT export.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/NotepadPanel.test.tsx
 * Invariants: Never clears unsaved user text on save error; syncs cleanly across sign-in/sign-out without clobbering active typing.
 */

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { triggerDownload } from "../lib/exporters";
import type { NotepadRead } from "../types/api";
import { CollapsibleCard } from "./CollapsibleCard";

export const DEFAULT_AUTOSAVE_DELAY_MS = 1200;

export interface NotepadPanelProps {
  isAuthenticated: boolean;
  notepad: NotepadRead | null;
  onSaveNotepad: (content: string) => Promise<boolean>;
  autoSaveDelayMs?: number;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function formatUpdatedAt(iso: string | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function NotepadPanel({
  isAuthenticated,
  notepad,
  onSaveNotepad,
  autoSaveDelayMs = DEFAULT_AUTOSAVE_DELAY_MS,
}: NotepadPanelProps) {
  const [draft, setDraft] = useState<string>(notepad?.content ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const lastSyncedIdRef = useRef<string | null>(notepad?.id ?? null);
  const lastSavedContentRef = useRef<string>(notepad?.content ?? "");
  const draftRef = useRef<string>(draft);
  draftRef.current = draft;

  useEffect(() => {
    if (!isAuthenticated || !notepad) {
      if (lastSyncedIdRef.current !== null || lastSavedContentRef.current !== "") {
        setDraft("");
        lastSyncedIdRef.current = null;
        lastSavedContentRef.current = "";
        setSaveFailed(false);
        setConfirmClear(false);
      }
      return;
    }

    if (lastSyncedIdRef.current !== notepad.id) {
      setDraft(notepad.content);
      lastSyncedIdRef.current = notepad.id;
      lastSavedContentRef.current = notepad.content;
      setSaveFailed(false);
      setConfirmClear(false);
      return;
    }

    if (notepad.content !== lastSavedContentRef.current) {
      if (draftRef.current === lastSavedContentRef.current) {
        setDraft(notepad.content);
      }
      lastSavedContentRef.current = notepad.content;
    }
  }, [isAuthenticated, notepad]);

  const savedContent = notepad?.content ?? "";
  const isDirty = isAuthenticated && draft !== savedContent;

  const persist = useCallback(
    async (contentToSave: string): Promise<boolean> => {
      if (!isAuthenticated || isSaving) return false;
      setIsSaving(true);
      setSaveFailed(false);
      try {
        const ok = await onSaveNotepad(contentToSave);
        if (!ok) {
          setSaveFailed(true);
        }
        return ok;
      } finally {
        setIsSaving(false);
      }
    },
    [isAuthenticated, isSaving, onSaveNotepad],
  );

  useEffect(() => {
    if (!isAuthenticated || !isDirty || isSaving || saveFailed) return;
    const timer = setTimeout(() => {
      void persist(draftRef.current);
    }, autoSaveDelayMs);
    return () => clearTimeout(timer);
  }, [autoSaveDelayMs, draft, isAuthenticated, isDirty, isSaving, persist, saveFailed]);

  function handleChange(nextValue: string): void {
    setDraft(nextValue);
    setSaveFailed(false);
    setConfirmClear(false);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>): void {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (isAuthenticated && isDirty && !isSaving) {
        void persist(draft);
      }
    }
  }

  async function handleConfirmClear(): Promise<void> {
    setDraft("");
    setConfirmClear(false);
    setSaveFailed(false);
    if (isAuthenticated) {
      await persist("");
    }
  }

  function handleDownloadTxt(): void {
    triggerDownload("money-plan-notes.txt", draft, "text/plain;charset=utf-8");
  }

  const wordCount = countWords(draft);
  const charCount = draft.length;
  const formattedUpdatedAt = formatUpdatedAt(notepad?.updated_at);

  let statusLabel = "Sign in to save notes";
  let statusTone = "bg-slate-100 text-slate-600";
  if (isAuthenticated) {
    if (isSaving) {
      statusLabel = "Saving…";
      statusTone = "bg-amber-50 text-amber-800 ring-1 ring-amber-200";
    } else if (saveFailed) {
      statusLabel = "Save failed — retry";
      statusTone = "bg-red-50 text-red-700 ring-1 ring-red-200";
    } else if (isDirty) {
      statusLabel = "Unsaved changes";
      statusTone = "bg-amber-50 text-amber-800 ring-1 ring-amber-200";
    } else {
      statusLabel = formattedUpdatedAt ? `Saved • ${formattedUpdatedAt}` : "Saved";
      statusTone = "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200";
    }
  }

  return (
    <div data-component="notepad-panel" className="space-y-4">
      <CollapsibleCard
        cardId="notes-scratchpad"
        dataHelpTitle="Personal Account Notepad"
        dataHelp="A private scratchpad saved strictly to your user account. Notes auto-save shortly after you stop typing, or press Ctrl/Cmd+S or Save Notes at any time. Never shared with sponsors."
        className="sm:p-6"
        bodyClassName="space-y-4"
        title="Scratchpad"
        subtitle="Private to your account • auto-saves while you type (Ctrl/Cmd+S to save now)"
        headerActions={
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="notepad-status"
              className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusTone}`}
            >
              {statusLabel}
            </span>
            <button
              type="button"
              disabled={!isAuthenticated || isSaving || !isDirty}
              onClick={() => void persist(draft)}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-slate-800 disabled:opacity-50"
            >
              {isSaving ? "Saving…" : "Save Notes"}
            </button>
            <button
              type="button"
              disabled={charCount === 0}
              onClick={handleDownloadTxt}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              Download .txt
            </button>
            {confirmClear ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleConfirmClear()}
                  className="rounded-md bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-700"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!isAuthenticated || isSaving || charCount === 0}
                onClick={() => setConfirmClear(true)}
                className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-50"
              >
                Clear
              </button>
            )}
          </div>
        }
      >

        <label className="block">
          <span className="sr-only">Personal Notes</span>
          <textarea
            aria-label="Personal Notes"
            value={draft}
            disabled={!isAuthenticated}
            onChange={(e) => handleChange(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={16}
            placeholder={
              isAuthenticated
                ? "Jot down spending plan thoughts, PRG action items, creditor call notes, or recovery reflections…"
                : "Sign in to write and save persistent notes for your account."
            }
            className="min-h-[420px] w-full resize-y rounded-lg border border-slate-300 bg-white p-4 font-sans text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-500"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span data-testid="notepad-counts">
            {wordCount} {wordCount === 1 ? "word" : "words"} &bull; {charCount.toLocaleString()}{" "}
            {charCount === 1 ? "character" : "characters"}
          </span>
          <span>Persisted per user account &bull; never included in sponsor summaries</span>
        </div>
      </CollapsibleCard>
    </div>
  );
}
