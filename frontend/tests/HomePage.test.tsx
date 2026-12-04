import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HomePage from "../src/app/page";

describe("HomePage", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders the Money Plan workbench container", () => {
    render(<HomePage />);
    expect(screen.getByText("Money Plan")).toBeTruthy();
  });

  it("defaults the top Active Month filter to the current local month", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 2, 15, 12, 0, 0)); // March 15, 2027
    render(<HomePage />);
    const monthInputs = screen.getAllByLabelText("Active Month") as HTMLInputElement[];
    expect(monthInputs.length).toBeGreaterThan(0);
    for (const input of monthInputs) {
      expect(input.value).toBe("2027-03");
    }
  });
});
