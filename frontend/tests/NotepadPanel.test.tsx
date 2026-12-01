import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotepadPanel } from "../src/components/NotepadPanel";
import type { NotepadRead } from "../src/types/api";

const SAMPLE_NOTEPAD: NotepadRead = {
  id: "pad-1",
  user_id: "u-1",
  content: "Initial saved notes",
  created_at: "2026-11-25T00:00:00Z",
  updated_at: "2026-11-25T00:10:00Z",
};

describe("NotepadPanel", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("loads persisted notes, supports manual save and debounced auto-save, and tracks word count", async () => {
    vi.useFakeTimers();
    const onSaveNotepad = vi.fn(async () => true);

    render(
      <NotepadPanel
        isAuthenticated={true}
        notepad={SAMPLE_NOTEPAD}
        onSaveNotepad={onSaveNotepad}
        autoSaveDelayMs={500}
      />,
    );

    const textarea = screen.getByLabelText("Personal Notes") as HTMLTextAreaElement;
    expect(textarea.value).toBe("Initial saved notes");
    expect(screen.getByTestId("notepad-counts").textContent).toContain("3 words");

    // Typing triggers debounced auto-save
    fireEvent.change(textarea, { target: { value: "Call sponsor before Friday" } });
    expect(screen.getByTestId("notepad-status").textContent).toBe("Unsaved changes");

    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });
    expect(onSaveNotepad).toHaveBeenCalledWith("Call sponsor before Friday");

    // Manual Ctrl+S save
    fireEvent.change(textarea, { target: { value: "Updated via shortcut" } });
    await act(async () => {
      fireEvent.keyDown(textarea, { key: "s", ctrlKey: true });
      await Promise.resolve();
    });
    expect(onSaveNotepad).toHaveBeenLastCalledWith("Updated via shortcut");
  });

  it("preserves user text and shows retry status when saving fails", async () => {
    const onSaveNotepad = vi.fn(async () => false);

    render(
      <NotepadPanel
        isAuthenticated={true}
        notepad={SAMPLE_NOTEPAD}
        onSaveNotepad={onSaveNotepad}
        autoSaveDelayMs={5000}
      />,
    );

    const textarea = screen.getByLabelText("Personal Notes") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Do not lose this text" } });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save Notes" }));
      await Promise.resolve();
    });

    expect(textarea.value).toBe("Do not lose this text");
    expect(screen.getByTestId("notepad-status").textContent).toBe("Save failed — retry");
  });

  it("disables editing when signed out and supports two-step clear when signed in", async () => {
    const onSaveNotepad = vi.fn(async () => true);

    const { rerender } = render(
      <NotepadPanel isAuthenticated={false} notepad={null} onSaveNotepad={onSaveNotepad} />,
    );
    expect((screen.getByLabelText("Personal Notes") as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.getByTestId("notepad-status").textContent).toBe("Sign in to save notes");

    rerender(
      <NotepadPanel
        isAuthenticated={true}
        notepad={SAMPLE_NOTEPAD}
        onSaveNotepad={onSaveNotepad}
      />,
    );
    expect((screen.getByLabelText("Personal Notes") as HTMLTextAreaElement).value).toBe(
      "Initial saved notes",
    );

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirm Clear" }));
      await Promise.resolve();
    });
    expect(onSaveNotepad).toHaveBeenCalledWith("");
    expect((screen.getByLabelText("Personal Notes") as HTMLTextAreaElement).value).toBe("");
  });
});
