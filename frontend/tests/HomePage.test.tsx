import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import HomePage from "../src/app/page";

describe("HomePage", () => {
  it("renders the Money Plan workbench container", () => {
    render(<HomePage />);
    expect(screen.getByText("Money Plan")).toBeTruthy();
  });
});
