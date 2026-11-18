import { describe, expect, it } from "vitest";

import { MAX_ASSISTANT_CHARS, MAX_BODY_BYTES, MAX_USER_CHARS, clientIp, isBlankText, parseChatRequest } from "./validate";

const body = (value: unknown): string => JSON.stringify(value);
const user = (content: string) => ({ role: "user", content });
const assistant = (content: string) => ({ role: "assistant", content });

describe("isBlankText", () => {
  it("is true for whitespace and zero-width characters only", () => {
    expect(isBlankText(" \u200b\u200c\u200d\ufeff\n")).toBe(true);
    expect(isBlankText("")).toBe(true);
    expect(isBlankText("a\u200b")).toBe(false);
  });
});

describe("parseChatRequest", () => {
  it("accepts a normal request", () => {
    const request = parseChatRequest(body({ lang: "ko", messages: [user("  hello  ")] }));
    expect(request).toEqual({ lang: "ko", messages: [{ role: "user", content: "hello" }] });
  });

  it("rejects a body over the byte limit, counting bytes and not characters", () => {
    const ok = parseChatRequest(body({ lang: "en", messages: [user("a")] }));
    expect(ok).not.toBeNull();
    const padding = "가".repeat(Math.ceil(MAX_BODY_BYTES / 3));
    expect(parseChatRequest(body({ lang: "en", messages: [user("a")], pad: padding }))).toBeNull();
  });

  it("rejects malformed JSON, wrong lang and wrong shapes", () => {
    expect(parseChatRequest("not json")).toBeNull();
    expect(parseChatRequest("null")).toBeNull();
    expect(parseChatRequest(body({ lang: "ja", messages: [user("a")] }))).toBeNull();
    expect(parseChatRequest(body({ messages: [user("a")] }))).toBeNull();
    expect(parseChatRequest(body({ lang: "ko", messages: [] }))).toBeNull();
    expect(parseChatRequest(body({ lang: "ko", messages: "x" }))).toBeNull();
    expect(parseChatRequest(body({ lang: "ko", messages: [{ role: "system", content: "x" }] }))).toBeNull();
    expect(parseChatRequest(body({ lang: "ko", messages: [{ role: "user", content: 3 }] }))).toBeNull();
  });

  it("rejects an empty message", () => {
    expect(parseChatRequest(body({ lang: "ko", messages: [user("   ")] }))).toBeNull();
  });

  it("rejects a conversation that does not end with the user", () => {
    expect(parseChatRequest(body({ lang: "ko", messages: [user("a"), assistant("b")] }))).toBeNull();
  });

  it("keeps the last 8 messages and starts with a user message", () => {
    const messages = Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? user(`u${i}`) : assistant(`a${i}`)));
    messages.push(user("u10"));
    // 11 messages: last 8 are indexes 3..10, index 3 is an assistant message, so it is dropped too.
    const request = parseChatRequest(body({ lang: "en", messages }));
    expect(request?.messages).toHaveLength(7);
    expect(request?.messages[0]).toEqual({ role: "user", content: "u4" });

    const ten = Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? assistant(`a${i}`) : user(`u${i}`)));
    const even = parseChatRequest(body({ lang: "en", messages: ten }));
    // last 8 are indexes 2..9, index 2 is an assistant message, so it is dropped.
    expect(even?.messages).toHaveLength(7);
    expect(even?.messages[0].role).toBe("user");
  });

  it("keeps 8 messages when the first kept one is a user message", () => {
    const messages = Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? user(`u${i}`) : assistant(`a${i}`)));
    messages[9] = user("last");
    const request = parseChatRequest(body({ lang: "en", messages }));
    // last 8 are indexes 2..9: index 2 is a user message.
    expect(request?.messages).toHaveLength(8);
    expect(request?.messages[0]).toEqual({ role: "user", content: "u2" });
  });

  it("accepts roles that do not alternate", () => {
    const request = parseChatRequest(body({ lang: "ko", messages: [user("a"), user("b")] }));
    expect(request?.messages).toHaveLength(2);
  });

  it("truncates long text instead of rejecting it", () => {
    const request = parseChatRequest(
      body({ lang: "ko", messages: [user("x".repeat(MAX_USER_CHARS + 50)), assistant("y".repeat(MAX_ASSISTANT_CHARS + 50)), user("q")] }),
    );
    expect(request?.messages[0].content).toHaveLength(MAX_USER_CHARS);
    expect(request?.messages[1].content).toHaveLength(MAX_ASSISTANT_CHARS);
  });

  it("filters prefs and ignores invalid ones", () => {
    const good = parseChatRequest(
      body({ lang: "ko", messages: [user("a")], prefs: { position: "", role: "SA", industry: "", topics: ["ai"], interests: [] } }),
    );
    expect(good?.prefs?.role).toBe("SA");
    expect(good?.prefs?.topics).toEqual(["ai"]);

    const bad = parseChatRequest(body({ lang: "ko", messages: [user("a")], prefs: "oops" }));
    expect(bad).not.toBeNull();
    expect(bad?.prefs?.role ?? "").toBe("");
    expect(bad?.prefs?.topics ?? []).toEqual([]);

    const none = parseChatRequest(body({ lang: "ko", messages: [user("a")] }));
    expect(none?.prefs).toBeUndefined();
  });
});

describe("parseChatRequest fixes", () => {
  it("drops every leading assistant message", () => {
    const request = parseChatRequest(body({ lang: "en", messages: [assistant("a"), assistant("b"), user("q")] }));
    expect(request?.messages).toEqual([{ role: "user", content: "q" }]);
  });

  it("gives undefined prefs for missing, wrong-typed or empty prefs", () => {
    for (const prefs of ["oops", [], {}, 5, { a: { b: { c: { d: [[[[1]]]] } } } }, { topics: [], interests: [] }]) {
      const request = parseChatRequest(body({ lang: "ko", messages: [user("a")], prefs }));
      expect(request).not.toBeNull();
      expect(request?.prefs).toBeUndefined();
    }
    const nested = "[".repeat(1500) + "]".repeat(1500);
    const deep = parseChatRequest(`{"lang":"ko","messages":[{"role":"user","content":"a"}],"prefs":${nested}}`);
    expect(deep?.prefs).toBeUndefined();
  });

  it("keeps valid prefs", () => {
    const request = parseChatRequest(body({ lang: "ko", messages: [user("a")], prefs: { role: "SA" } }));
    expect(request?.prefs?.role).toBe("SA");
  });

  it("does not split a surrogate pair when cutting", () => {
    const text = "x".repeat(MAX_USER_CHARS - 1) + "😀" + "tail";
    const content = parseChatRequest(body({ lang: "ko", messages: [user(text)] }))?.messages[0].content ?? "";
    expect(Array.from(content)).toHaveLength(MAX_USER_CHARS);
    expect(content.endsWith("😀")).toBe(true);
    expect(/[\ud800-\udbff]$/.test(content)).toBe(false);
  });

  it("treats zero-width-only text as empty", () => {
    expect(parseChatRequest(body({ lang: "ko", messages: [user("\u200b \u200c\u200d\ufeff ")] }))).toBeNull();
    const ok = parseChatRequest(body({ lang: "ko", messages: [user(" a\u200b ")] }));
    expect(ok?.messages[0].content).toBe("a\u200b");
  });
});

describe("clientIp", () => {
  it("reduces IPv6 to its /64 prefix", () => {
    expect(clientIp("2001:db8:1:2:aaaa:bbbb:cccc:dddd, 10.0.0.1")).toBe("2001:db8:1:2");
    expect(clientIp("2001:db8::1, 10.0.0.1")).toBe("2001:db8:0:0");
    expect(clientIp("2001:DB8:1:2::5, 10.0.0.1")).toBe("2001:db8:1:2");
    expect(clientIp("::1, 10.0.0.1")).toBe("0:0:0:0");
    expect(clientIp("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2");
  });

  it("trims whitespace and skips empty entries", () => {
    expect(clientIp("  1.1.1.1 ,  2.2.2.2  ")).toBe("1.1.1.1");
    expect(clientIp("9.9.9.9,,1.1.1.1, ,2.2.2.2")).toBe("1.1.1.1");
    expect(clientIp(" , ")).toBe("unknown");
  });
});

describe("clientIp (original)", () => {
  it("takes the second value from the end", () => {
    expect(clientIp("1.1.1.1, 2.2.2.2")).toBe("1.1.1.1");
    expect(clientIp("9.9.9.9, 1.1.1.1, 2.2.2.2")).toBe("1.1.1.1");
  });

  it("uses the only value, or unknown", () => {
    expect(clientIp("1.1.1.1")).toBe("1.1.1.1");
    expect(clientIp(null)).toBe("unknown");
    expect(clientIp("")).toBe("unknown");
  });
});

describe("clientIp, IPv4-mapped addresses", () => {
  it("treats ::ffff:1.2.3.4 as the IPv4 address", () => {
    expect(clientIp("::ffff:1.2.3.4, 10.0.0.1")).toBe("1.2.3.4");
    expect(clientIp("::FFFF:1.2.3.4")).toBe("1.2.3.4");
    expect(clientIp("::ffff:102:304, 10.0.0.1")).toBe("1.2.3.4");
  });
});
