import { describe, expect, it, vi } from "vitest";
import { ApiError, MoneyPlanApiClient } from "../src/services/apiClient";

describe("MoneyPlanApiClient", () => {
  it("stores bearer token on login and attaches Authorization header on subsequent calls", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: "jwt-token-123",
            token_type: "bearer",
            user: {
              id: "u1",
              email: "alice@example.com",
              display_name: "Alice",
              role: "member",
              currency: "USD",
              timezone: "UTC",
              created_at: "2026-11-23T00:00:00Z",
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            total_savings: "2000.00",
            total_investments: "5000.00",
            total_assets: "7000.00",
            total_unsecured_debt: "1500.00",
            net_worth: "5500.00",
          }),
          { status: 200 },
        ),
      );

    const client = new MoneyPlanApiClient("http://api.local", fetchMock);
    const login = await client.login("alice@example.com", "Recovery2026!");
    expect(login.user.email).toBe("alice@example.com");
    expect(client.getToken()).toBe("jwt-token-123");

    const nw = await client.getNetWorth();
    expect(nw.net_worth).toBe("5500.00");

    const secondCallInit = fetchMock.mock.calls[1]?.[1] as RequestInit | undefined;
    const headers = secondCallInit?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer jwt-token-123");
  });

  it("maps structured backend DomainError payloads into ApiError", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ code: "SPONSOR_ACCESS_DENIED", message: "No active link" }),
        { status: 403 },
      ),
    );
    const client = new MoneyPlanApiClient("http://api.local", fetchMock);
    await expect(client.getSponseeSummary("u2", "2026-11")).rejects.toMatchObject({
      name: "ApiError",
      code: "SPONSOR_ACCESS_DENIED",
      statusCode: 403,
    });
    expect(ApiError).toBeDefined();
  });

  it("formats FastAPI 422 validation error arrays into readable messages", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          detail: [{ loc: ["body", "password"], msg: "String should have at least 8 characters" }],
        }),
        { status: 422 },
      ),
    );
    const client = new MoneyPlanApiClient("http://api.local", fetchMock);
    await expect(client.login("a@b.com", "short")).rejects.toMatchObject({
      name: "ApiError",
      code: "VALIDATION_ERROR",
      message: "password: String should have at least 8 characters",
      statusCode: 422,
    });
  });

  it("supports income, spending, debt, wealth, recovery, and sponsor endpoints", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({}), { status: 200 }),
    );
    const client = new MoneyPlanApiClient("http://api.local", fetchMock);
    client.setToken("tok-1");

    await client.getMe();
    await client.createIncomeSource({ name: "Salary", pay_structure: "fixed_monthly", fixed_monthly_amount: "4000.00" });
    await client.createCategory({ plan_id: "p1", name: "Books", type: "variable", planned_amount: "50.00" });
    await client.createDebt({ creditor_name: "Visa", balance: "1200.00", apr: "19.99", min_payment: "40.00", planned_payment: "100.00" });
    await client.createSavingsGoal({ name: "Prudent Reserve", target_amount: "3000.00" });
    await client.logTrigger({ urge_intensity: 7, emotions: ["stress"] });
    await client.createSponsorInvite({ expires_in_hours: 48, share_abstinence: true });
    await client.getNotepad();
    await client.saveNotepad("Keep spending plan simple.");
    await client.extractReceipt("coffee.jpg", "p1", "ZmFrZQ==", "2026-11-28");

    expect(fetchMock).toHaveBeenCalledTimes(10);
    const extractBody = JSON.parse(String(fetchMock.mock.calls[9]?.[1]?.body));
    expect(extractBody.client_date).toBe("2026-11-28");
  });
});
