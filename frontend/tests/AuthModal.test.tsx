import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuthModal } from "../src/components/AuthModal";

describe("AuthModal", () => {
  it("stays hidden when closed", () => {
    render(
      <AuthModal
        isOpen={false}
        mode="login"
        isSubmitting={false}
        onModeChange={vi.fn()}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens in login mode, switches to register mode, and submits credentials with role/currency", () => {
    const onModeChange = vi.fn();
    const onSubmit = vi.fn();

    const { rerender } = render(
      <AuthModal
        isOpen={true}
        mode="login"
        isSubmitting={false}
        onModeChange={onModeChange}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByLabelText("Display Name")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Register" }));
    expect(onModeChange).toHaveBeenCalledWith("register");

    rerender(
      <AuthModal
        isOpen={true}
        mode="register"
        isSubmitting={false}
        onModeChange={onModeChange}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "member@example.com" } });
    fireEvent.change(screen.getByLabelText("Display Name"), { target: { value: "Pat" } });
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: "sponsee" } });
    fireEvent.change(screen.getByLabelText("Base Currency"), { target: { value: "CAD" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "securepass123" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Account" }));

    expect(onSubmit).toHaveBeenCalledWith("register", {
      email: "member@example.com",
      displayName: "Pat",
      password: "securepass123",
      role: "sponsee",
      currency: "CAD",
    });
  });

  it("closes on close button, Escape key, and backdrop click", () => {
    const onClose = vi.fn();
    render(
      <AuthModal
        isOpen={true}
        mode="login"
        isSubmitting={false}
        onModeChange={vi.fn()}
        onClose={onClose}
        onSubmit={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByLabelText("Close authentication dialog"));
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("auth-modal-backdrop"));

    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
