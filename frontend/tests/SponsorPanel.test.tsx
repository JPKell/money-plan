import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SponsorPanel } from "../src/components/SponsorPanel";

describe("SponsorPanel", () => {
  it("generates invites, updates sponsee flags, and accepts sponsor invites", async () => {
    const onCreateInvite = vi.fn(async () => true);
    const onAcceptInvite = vi.fn(async () => true);
    const onUpdatePermissions = vi.fn(async () => true);

    render(
      <SponsorPanel
        currency="USD"
        user={{
          id: "u-sponsee",
          email: "sponsee@example.com",
          display_name: "Sam",
          role: "sponsee",
          currency: "USD",
          timezone: "UTC",
          created_at: "2026-11-01T00:00:00Z",
        }}
        links={[
          {
            id: "link-1",
            sponsor_id: "u-sponsor",
            sponsee_id: "u-sponsee",
            invite_token: null,
            status: "active",
            share_abstinence: true,
            share_spending_summary: false,
            share_triggers: false,
            share_prg: false,
          },
        ]}
        selectedSummary={null}
        onCreateInvite={onCreateInvite}
        onAcceptInvite={onAcceptInvite}
        onUpdatePermissions={onUpdatePermissions}
        onRevokeLink={vi.fn(async () => true)}
        onLoadSummary={vi.fn(async () => true)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Generate Invite Token" }));
    expect(onCreateInvite).toHaveBeenCalledWith(
      expect.objectContaining({ expires_in_hours: 48, share_abstinence: true }),
    );

    fireEvent.change(screen.getByLabelText("Sponsor Invite Token"), {
      target: { value: "tok-invite-999" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Accept Invite" }));
    expect(onAcceptInvite).toHaveBeenCalledWith("tok-invite-999");

    fireEvent.click(screen.getByLabelText("Spending Summary"));
    expect(onUpdatePermissions).toHaveBeenCalledWith("link-1", { share_spending_summary: true });
  });
});
