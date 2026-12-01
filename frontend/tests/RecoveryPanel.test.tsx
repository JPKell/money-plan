import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RecoveryPanel } from "../src/components/RecoveryPanel";

describe("RecoveryPanel", () => {
  it("submits abstinence check-ins and behavioral trigger logs", async () => {
    const onSubmitCheckin = vi.fn(async () => true);
    const onLogTrigger = vi.fn(async () => true);

    render(
      <RecoveryPanel
        currency="USD"
        isAuthenticated={true}
        streaks={{
          timezone: "UTC",
          today_local: "2026-11-24",
          current_streak_days: 12,
          longest_streak_days: 30,
          checked_in_today: false,
          month_summary: {
            month_year: "2026-11",
            abstinent_days: 20,
            lapse_days: 0,
            checked_in_days: 20,
            days_in_month: 30,
          },
        }}
        triggers={[]}
        triggerSummary={{
          window_days: 30,
          total_triggers: 4,
          spent_count: 1,
          urge_to_spend_conversion_rate: "0.25",
          average_urge_intensity: "6.50",
          top_emotions: [{ emotion: "stress", count: 3 }],
        }}
        windowDays={30}
        onWindowDaysChange={vi.fn(async () => {})}
        onSubmitCheckin={onSubmitCheckin}
        onLogTrigger={onLogTrigger}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Log Today's Abstinence Check-In/ }));
    expect(onSubmitCheckin).toHaveBeenCalledWith(
      true,
      "One day at a time without incurring unsecured debt.",
    );

    fireEvent.change(screen.getByLabelText("Trigger Situation"), {
      target: { value: "Late night online shopping" },
    });
    fireEvent.change(screen.getByLabelText("Alternative Action Taken"), {
      target: { value: "Called sponsor" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record Trigger Event" }));

    expect(onLogTrigger).toHaveBeenCalledWith(
      expect.objectContaining({
        urge_intensity: 6,
        emotions: ["stress"],
        situation: "Late night online shopping",
        alternative_action: "Called sponsor",
      }),
    );
  });
});
