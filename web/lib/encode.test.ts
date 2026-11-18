import { describe, expect, it } from "vitest";

import { encodeText } from "./encode";

describe("encodeText", () => {
  it("encodes plain and Korean text like encodeURIComponent", () => {
    expect(encodeText("agent core")).toBe("agent%20core");
    expect(encodeText("에이전트")).toBe(encodeURIComponent("에이전트"));
  });

  it("drops a lone surrogate instead of throwing", () => {
    expect(() => encodeText("ab\uD83D")).not.toThrow();
    expect(encodeText("ab\uD83D")).toBe("ab");
    expect(encodeText("\uDE00x가")).toBe(encodeURIComponent("x가"));
  });

  it("keeps a complete emoji", () => {
    expect(encodeText("a😀")).toBe(encodeURIComponent("a😀"));
  });
});
