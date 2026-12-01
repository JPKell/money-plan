"use client";
/**
 * Purpose: Render an accessible Settings modal allowing each user to configure their Receipt AI provider, endpoint URL, vision model, and encrypted API key.
 * Role: component
 * Patterns: none
 * Tests: frontend/tests/SettingsModal.test.tsx
 * Invariants: Never pre-fills or logs plaintext API keys; uses theme-native surface/border/text classes across all themes.
 */

import { useEffect, useState, type FormEvent } from "react";
import type { AISettingsRead, AISettingsUpdate, AIWarmupRead, ReceiptProvider } from "../types/api";

export interface SettingsModalProps {
  open: boolean;
  isAuthenticated: boolean;
  settings: AISettingsRead | null;
  onClose: () => void;
  onSave: (payload: AISettingsUpdate) => Promise<boolean>;
  onWarmup?: () => Promise<AIWarmupRead | null>;
}

const PROVIDER_PRESETS: Array<{
  label: string;
  baseUrl: string;
  model: string;
  hint: string;
}> = [
  {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    hint: "Requires an OpenAI API key",
  },
  {
    label: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
    hint: "Requires a Google AI Studio API key",
  },
  {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "openai/gpt-4o-mini",
    hint: "Requires an OpenRouter API key",
  },
  {
    label: "Local / Ollama",
    baseUrl: "http://localhost:11434/v1",
    model: "llama3.2-vision",
    hint: "API key optional for local OpenAI-compatible servers",
  },
];

export function SettingsModal({
  open,
  isAuthenticated,
  settings,
  onClose,
  onSave,
  onWarmup,
}: SettingsModalProps) {
  const [provider, setProvider] = useState<ReceiptProvider>(
    settings?.ai_receipt_provider ?? "default",
  );
  const [baseUrl, setBaseUrl] = useState(settings?.ai_base_url ?? "");
  const [model, setModel] = useState(settings?.ai_vision_model ?? "");
  const [apiKey, setApiKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [warmingUp, setWarmingUp] = useState(false);
  const [warmupNote, setWarmupNote] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setProvider(settings?.ai_receipt_provider ?? "default");
    setBaseUrl(settings?.ai_base_url ?? "");
    setModel(settings?.ai_vision_model ?? "");
    setApiKey("");
    setClearKey(false);
    setWarmupNote(null);
  }, [open, settings]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setSaving(true);
    try {
      const ok = await onSave({
        ai_receipt_provider: provider,
        ai_base_url: baseUrl.trim(),
        ai_vision_model: model.trim(),
        ai_api_key: apiKey.trim() ? apiKey.trim() : null,
        clear_api_key: clearKey,
      });
      if (ok) {
        setApiKey("");
        setClearKey(false);
        onClose();
      }
    } finally {
      setSaving(false);
    }
  }

  const serverDefaultLabel =
    settings?.server_default_provider === "vision_llm" ? "Vision AI" : "Mock / Demo";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      data-component="settings-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="settings-modal-title" className="text-lg font-semibold text-slate-900">
              Receipt AI Settings
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Choose how receipt photos and uploads are extracted for your account.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close settings modal"
            onClick={onClose}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <label className="block text-xs font-medium text-slate-700">
            Receipt AI Provider
            <select
              aria-label="Receipt AI Provider"
              value={provider}
              onChange={(e) => setProvider(e.target.value as ReceiptProvider)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="default">
                Use Server Default ({serverDefaultLabel})
              </option>
              <option value="vision_llm">Vision AI Endpoint (OpenAI-compatible)</option>
              <option value="mock">Local Mock / Demo Mode</option>
            </select>
          </label>

          {provider === "vision_llm" && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div>
                <p className="text-[11px] font-medium text-slate-600">Quick Presets</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {PROVIDER_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      title={preset.hint}
                      onClick={() => {
                        setBaseUrl(preset.baseUrl);
                        setModel(preset.model);
                      }}
                      className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block text-xs font-medium text-slate-700">
                API Base URL (OpenAI-compatible)
                <input
                  aria-label="AI API Base URL"
                  type="url"
                  placeholder="https://api.openai.com/v1"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </label>

              <label className="block text-xs font-medium text-slate-700">
                Vision Model
                <input
                  aria-label="AI Vision Model"
                  type="text"
                  placeholder="gpt-4o-mini"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="settings-ai-api-key" className="font-medium text-slate-700">
                    API Key
                  </label>
                  {settings?.has_api_key && !clearKey && (
                    <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-700">
                      Saved: {settings.api_key_hint || "••••"}
                    </span>
                  )}
                </div>
                <input
                  id="settings-ai-api-key"
                  aria-label="AI API Key"
                  type="password"
                  autoComplete="new-password"
                  placeholder={
                    settings?.has_api_key
                      ? "Leave blank to keep saved key"
                      : "Optional for local endpoints; required for cloud APIs"
                  }
                  value={apiKey}
                  disabled={clearKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-50"
                />
                {settings?.has_api_key && (
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={clearKey}
                      onChange={(e) => {
                        setClearKey(e.target.checked);
                        if (e.target.checked) setApiKey("");
                      }}
                    />
                    Clear saved API key
                  </label>
                )}
              </div>

              <p className="text-[11px] text-slate-500">
                API keys are encrypted at rest on the server and never sent back to the browser.
              </p>
            </div>
          )}

          {settings && provider !== "vision_llm" && settings.has_api_key && (
            <p className="text-xs text-slate-500">
              Your saved API key ({settings.api_key_hint || "••••"}) remains stored securely if you
              switch back to Vision AI later.
            </p>
          )}

          {warmupNote && (
            <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              {warmupNote}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div>
              {onWarmup && (provider === "vision_llm" || settings?.effective_provider === "vision_llm") && (
                <button
                  type="button"
                  disabled={!isAuthenticated || warmingUp || saving}
                  onClick={async () => {
                    setWarmingUp(true);
                    setWarmupNote(null);
                    try {
                      const res = await onWarmup();
                      if (res) setWarmupNote(res.message);
                    } finally {
                      setWarmingUp(false);
                    }
                  }}
                  className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                >
                  {warmingUp ? "Warming up…" : "Warm Up Model"}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!isAuthenticated || saving}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save Settings"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
