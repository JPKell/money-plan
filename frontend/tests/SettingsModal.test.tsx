/**
 * Purpose: Verify SettingsModal renders AI provider controls, preset buttons, masked key state, and submits updates.
 * Role: test
 * Patterns: contract-first-test
 * Tests: frontend/tests/SettingsModal.test.tsx
 * Invariants: Never pre-fills plaintext API keys; supports presets and clear-key toggle.
 */

import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SettingsModal } from "../src/components/SettingsModal";

describe("SettingsModal", () => {
  it("loads current AI settings, applies provider presets, and saves updated settings", async () => {
    const onSave = vi.fn(async () => true);
    const onClose = vi.fn();

    render(
      <SettingsModal
        open={true}
        isAuthenticated={true}
        settings={{
          ai_receipt_provider: "default",
          ai_base_url: "",
          ai_vision_model: "",
          has_api_key: true,
          api_key_hint: "sk-...4321",
          server_default_provider: "mock",
          effective_provider: "mock",
        }}
        onClose={onClose}
        onSave={onSave}
      />,
    );

    expect(screen.getByText(/Receipt AI Settings/i)).toBeTruthy();
    expect(screen.getByText(/sk-\.\.\.4321/)).toBeTruthy();

    // Switch provider to Vision AI and click Local / Ollama preset
    fireEvent.change(screen.getByLabelText("Receipt AI Provider"), {
      target: { value: "vision_llm" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Local / Ollama" }));

    expect((screen.getByLabelText("AI API Base URL") as HTMLInputElement).value).toBe(
      "http://localhost:11434/v1",
    );
    expect((screen.getByLabelText("AI Vision Model") as HTMLInputElement).value).toBe(
      "llama3.2-vision",
    );

    fireEvent.change(screen.getByLabelText("AI API Key"), {
      target: { value: "sk-new-key-9876" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save Settings" }));
      await Promise.resolve();
    });

    expect(onSave).toHaveBeenCalledWith({
      ai_receipt_provider: "vision_llm",
      ai_base_url: "http://localhost:11434/v1",
      ai_vision_model: "llama3.2-vision",
      ai_api_key: "sk-new-key-9876",
      clear_api_key: false,
    });
  });
});
