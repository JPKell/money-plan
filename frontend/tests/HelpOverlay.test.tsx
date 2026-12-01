import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HelpButton, HelpOverlay } from "../src/components/HelpOverlay";

describe("HelpOverlay & HelpButton", () => {
  it("toggles help mode and shows floating popup when hovering data-help elements", () => {
    const onToggle = vi.fn();
    const onClose = vi.fn();

    const { rerender } = render(
      <div>
        <HelpButton
          active={false}
          pageTitle="Flexible Income"
          pageSummary="Track paychecks and gig income."
          onToggle={onToggle}
        />
        <HelpOverlay active={false} onClose={onClose} />
        <div
          data-help-title="Normalized vs Actual"
          data-help="Normalized averages variable paychecks into a steady monthly baseline, while Actual is what you received inside the selected month."
        >
          Normalized / Mo
        </div>
      </div>,
    );

    fireEvent.click(screen.getByLabelText("Toggle interactive help"));
    expect(onToggle).toHaveBeenCalledTimes(1);

    // When inactive, hovering does not show overlay tooltip
    fireEvent.mouseOver(screen.getByText("Normalized / Mo"));
    expect(screen.queryByText("Normalized vs Actual")).toBeNull();

    // Activate help mode
    rerender(
      <div>
        <HelpButton
          active={true}
          pageTitle="Flexible Income"
          pageSummary="Track paychecks and gig income."
          onToggle={onToggle}
        />
        <HelpOverlay active={true} onClose={onClose} />
        <div
          data-help-title="Normalized vs Actual"
          data-help="Normalized averages variable paychecks into a steady monthly baseline, while Actual is what you received inside the selected month."
        >
          Normalized / Mo
        </div>
      </div>,
    );

    expect(document.documentElement.getAttribute("data-help-active")).toBe("true");
    fireEvent.mouseOver(screen.getByText("Normalized / Mo"));
    expect(screen.getByText("Normalized vs Actual")).toBeTruthy();
    expect(screen.getByText(/averages variable paychecks/i)).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
