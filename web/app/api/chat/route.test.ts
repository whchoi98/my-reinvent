import { describe, expect, it } from "vitest";

import { POST } from "./route";

const post = (body: string, headers: Record<string, string> = {}) =>
  POST(new Request("http://localhost/api/chat", { method: "POST", body, headers }));

describe("POST /api/chat", () => {
  it("rejects a declared body over 7,000 bytes", async () => {
    const response = await post("{}", { "content-length": "7001" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ code: "invalid" });
  });

  it("rejects a body over 7,000 bytes that the length header hides", async () => {
    const response = await post("x".repeat(7001), { "content-length": "10" });
    expect(response.status).toBe(400);
  });

  it("rejects a malformed body", async () => {
    expect((await post("not json")).status).toBe(400);
  });
});
