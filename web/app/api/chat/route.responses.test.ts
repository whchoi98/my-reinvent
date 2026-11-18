import { describe, expect, it, vi } from "vitest";

const handleChat = vi.fn();
vi.mock("@/lib/chat/service", () => ({ handleChat, productionDeps: () => ({}) }));

const { POST } = await import("./route");
const post = () => POST(new Request("http://localhost/api/chat", { method: "POST", body: "{}" }));

describe("POST /api/chat responses", () => {
  it("streams with the event-stream headers", async () => {
    handleChat.mockResolvedValue({ status: 200, stream: new Response("data: {}\n\n").body });
    const response = await post();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-accel-buffering")).toBe("no");
    expect(await response.text()).toBe("data: {}\n\n");
  });

  it("answers 429 and 503 with a JSON code", async () => {
    handleChat.mockResolvedValue({ status: 429, code: "rate" });
    const rate = await post();
    expect(rate.status).toBe(429);
    expect(await rate.json()).toEqual({ code: "rate" });
    handleChat.mockResolvedValue({ status: 503, code: "budget" });
    const budget = await post();
    expect(budget.status).toBe(503);
    expect(await budget.json()).toEqual({ code: "budget" });
    expect(budget.headers.get("cache-control")).toBe("no-store");
  });
});
