import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TopNavbar, type NavTab } from "../src/components/TopNavbar";
import type { UserRead } from "../src/types/api";

const TABS: NavTab[] = [
  { id: "overview", label: "Overview", title: "Overview" },
  { id: "income", label: "Income", title: "Flexible Income" },
  { id: "debts", label: "Debts", title: "Debts & Cards" },
  { id: "sponsor", label: "Sponsor", title: "Sponsor Sharing" },
];

const SAMPLE_USER: UserRead = {
  id: "u-1",
  email: "member@example.com",
  display_name: "Alex Recovery",
  role: "sponsee",
  currency: "USD",
  timezone: "UTC",
  created_at: "2026-11-01T00:00:00Z",
};

describe("TopNavbar", () => {
  it("renders brand, tabs, month input, theme/mode controls, and auth triggers when signed out", () => {
    const onSelectTab = vi.fn();
    const onMonthChange = vi.fn();
    const onThemeChange = vi.fn();
    const onToggleColorMode = vi.fn();
    const onOpenAuth = vi.fn();
    const onSignOut = vi.fn();

    render(
      <TopNavbar
        tabs={TABS}
        activeTab="overview"
        onSelectTab={onSelectTab}
        monthYear="2026-11"
        onMonthChange={onMonthChange}
        theme="slate"
        colorMode="light"
        onThemeChange={onThemeChange}
        onToggleColorMode={onToggleColorMode}
        user={null}
        onOpenAuth={onOpenAuth}
        onSignOut={onSignOut}
      />,
    );

    expect(screen.getByTestId("brand-dollar-icon")).toBeTruthy();
    expect(screen.getByText("Money Plan")).toBeTruthy();

    const sponsorTab = screen.getByRole("button", { name: "Sponsor" });
    expect(sponsorTab.getAttribute("title")).toBe("Sponsor Sharing");
    fireEvent.click(sponsorTab);
    expect(onSelectTab).toHaveBeenCalledWith("sponsor");

    fireEvent.change(screen.getByLabelText("Active Month"), { target: { value: "2026-12" } });
    expect(onMonthChange).toHaveBeenCalledWith("2026-12");

    fireEvent.change(screen.getByLabelText("Color Theme"), { target: { value: "ocean" } });
    expect(onThemeChange).toHaveBeenCalledWith("ocean");

    fireEvent.click(screen.getByLabelText("Switch to dark mode"));
    expect(onToggleColorMode).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByRole("button", { name: "Sign In" })[0]!);
    expect(onOpenAuth).toHaveBeenCalledWith("login");

    fireEvent.click(screen.getByRole("button", { name: "Register" }));
    expect(onOpenAuth).toHaveBeenCalledWith("register");
  });

  it("shows user identity and sign-out control when signed in", () => {
    const onSignOut = vi.fn();

    render(
      <TopNavbar
        tabs={TABS}
        activeTab="overview"
        onSelectTab={vi.fn()}
        monthYear="2026-11"
        onMonthChange={vi.fn()}
        user={SAMPLE_USER}
        onOpenAuth={vi.fn()}
        onSignOut={onSignOut}
      />,
    );

    expect(screen.getByText("Alex Recovery (sponsee)")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Register" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});
