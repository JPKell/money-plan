import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { CollapsibleCard } from "../src/components/CollapsibleCard";

describe("CollapsibleCard", () => {
  beforeEach(() => {
    try {
      window.localStorage?.clear?.();
    } catch {
      // ignore when localStorage is unavailable in test runtime
    }
  });

  it("renders expanded by default, toggles body visibility on header click, and keeps header actions accessible", () => {
    render(
      <CollapsibleCard
        cardId="test-card-1"
        title="Sample Card"
        subtitle="Card details"
        headerActions={<button type="button">Action</button>}
      >
        <p>Card body content</p>
      </CollapsibleCard>,
    );

    const toggle = screen.getByRole("button", { name: /Sample Card/i });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Card body content")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Action" })).toBeTruthy();

    // Collapse
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Card body content")).toBeNull();
    // Header action stays visible even while collapsed
    expect(screen.getByRole("button", { name: "Action" })).toBeTruthy();

    // Expand again
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Card body content")).toBeTruthy();
  });

  it("supports defaultCollapsed and preserves data-help attributes", () => {
    const { container } = render(
      <CollapsibleCard
        cardId="test-card-2"
        title="Initially Collapsed"
        defaultCollapsed={true}
        dataComponent="custom-card"
        dataHelpTitle="Help Title"
        dataHelp="Helpful description"
      >
        <p>Hidden body</p>
      </CollapsibleCard>,
    );

    expect(screen.queryByText("Hidden body")).toBeNull();
    const root = container.querySelector('[data-component="custom-card"]');
    expect(root?.getAttribute("data-help-title")).toBe("Help Title");
    expect(root?.getAttribute("data-help")).toBe("Helpful description");

    fireEvent.click(screen.getByRole("button", { name: /Initially Collapsed/i }));
    expect(screen.getByText("Hidden body")).toBeTruthy();
  });
});
