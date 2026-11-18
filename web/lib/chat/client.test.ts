import { describe, expect, it } from "vitest";

import { applyEvent, fitMessages, fitRequest, readEvents, streamChat } from "./client";
import type { ChatEvent, ChatMessage, ChatRequest } from "./types";

const bytes = (messages: ChatMessage[]) => new TextEncoder().encode(JSON.stringify(messages)).length;

describe("fitMessages", () => {
  it("trims text and cuts user messages at 1,000 and assistant messages at 1,500 characters", () => {
    const out = fitMessages([
      { role: "user", content: `  ${"가".repeat(1200)}  ` },
      { role: "assistant", content: "b".repeat(1700) },
      { role: "user", content: "마지막" },
    ]);
    expect(out[0].content).toHaveLength(1000);
    expect(out[1].content).toHaveLength(1500);
    expect(out[2].content).toBe("마지막");
  });

  it("drops the oldest messages first and keeps the last user message", () => {
    const long = (role: ChatMessage["role"], ch: string): ChatMessage => ({ role, content: ch.repeat(role === "user" ? 1000 : 1500) });
    const input = [long("user", "가"), long("assistant", "나"), long("user", "다"), long("assistant", "라"), long("user", "마")];
    const out = fitMessages(input);
    expect(bytes(out)).toBeLessThanOrEqual(6500);
    expect(out.at(-1)).toEqual(long("user", "마"));
    expect(out.length).toBeLessThan(input.length);
    expect(out[0].content).not.toContain("가");
  });

  it("keeps at most 8 messages and honors a smaller limit", () => {
    const input: ChatMessage[] = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }));
    input.push({ role: "user", content: "last" });
    expect(fitMessages(input)).toHaveLength(8);
    const out = fitMessages([{ role: "user", content: "a".repeat(300) }, { role: "user", content: "b".repeat(300) }], 400);
    expect(out).toEqual([{ role: "user", content: "b".repeat(300) }]);
  });

  it("skips empty messages (an aborted answer) and never cuts a character in half", () => {
    const out = fitMessages([{ role: "user", content: "q" }, { role: "assistant", content: "  " }, { role: "user", content: "😀".repeat(1100) }]);
    expect(out).toHaveLength(2);
    expect([...out[1].content]).toHaveLength(1000);
  });

  it("keeps the last message even when it alone is over the limit", () => {
    const out = fitMessages([{ role: "user", content: "x".repeat(1000) }], 100);
    expect(out).toHaveLength(1);
  });
});

const bodyBytes = (request: ChatRequest) => new TextEncoder().encode(JSON.stringify(request)).length;

describe("fitRequest", () => {
  const prefs = {
    position: "" as const, role: "솔루션 아키텍트", industry: "금융",
    topics: Array.from({ length: 60 }, (_, i) => `주제-${"가".repeat(30)}${i}`),
    interests: Array.from({ length: 60 }, (_, i) => `관심-${"나".repeat(30)}${i}`),
  };

  it("leaves a request that fits unchanged", () => {
    const request: ChatRequest = { lang: "ko", messages: [{ role: "user", content: "안녕" }], prefs };
    const small = { ...request, prefs: { ...prefs, topics: ["a"], interests: ["b"] } };
    expect(fitRequest(small)).toEqual(small);
  });

  it("keeps the whole body under 7,000 bytes for a long Korean conversation with large prefs", () => {
    const messages: ChatMessage[] = [];
    for (let i = 0; i < 4; i++) messages.push({ role: "user", content: "가".repeat(1000) }, { role: "assistant", content: "나".repeat(1500) });
    messages.push({ role: "user", content: "다".repeat(1000) });
    const out = fitRequest({ lang: "ko", messages, prefs });
    expect(bodyBytes(out)).toBeLessThanOrEqual(6800);
    expect(out.messages.at(-1)?.content).toBe("다".repeat(1000));
  });

  it("drops prefs only when the last message alone does not fit with them", () => {
    const request: ChatRequest = { lang: "ko", messages: [{ role: "user", content: "가".repeat(1000) }], prefs };
    const out = fitRequest(request);
    expect(out.prefs).toBeUndefined();
    expect(out.messages).toHaveLength(1);
    expect(bodyBytes(out)).toBeLessThanOrEqual(6800);
  });

  it("still fits when the last message is full of characters that JSON escapes", () => {
    const out = fitRequest({ lang: "en", messages: [{ role: "user", content: '"\n'.repeat(400) }], prefs });
    expect(bodyBytes(out)).toBeLessThanOrEqual(6800);
    expect(out.messages).toHaveLength(1);
  });
});

describe("applyEvent", () => {
  it("adds text, clears everything shown so far on reset, and ignores other events", () => {
    let shown = "";
    for (const event of [
      { type: "text", text: "도구를 부르겠습니다. " },
      { type: "status", tool: "search_sessions" },
      { type: "reset" },
      { type: "text", text: "답" },
      { type: "text", text: "입니다" },
    ] as ChatEvent[]) shown = applyEvent(shown, event);
    expect(shown).toBe("답입니다");
    expect(applyEvent("a", { type: "done", cached: false })).toBe("a");
  });

  it("reads a reset event from the stream", () => {
    expect(readEvents('data: {"type":"reset"}\n\n')).toEqual({ events: [{ type: "reset" }], rest: "" });
  });
});

describe("readEvents", () => {
  const status: ChatEvent = { type: "status", tool: "search_sessions" };
  const line = (event: ChatEvent) => `data: ${JSON.stringify(event)}\n\n`;

  it("reads whole events and returns the unfinished rest", () => {
    const { events, rest } = readEvents(line(status) + line({ type: "text", text: "안" }) + 'data: {"type":"te');
    expect(events).toEqual([status, { type: "text", text: "안" }]);
    expect(rest).toBe('data: {"type":"te');
  });

  it("gives the same events when the text arrives in arbitrary pieces", () => {
    const whole = line(status) + line({ type: "text", text: "한글 답" }) + line({ type: "done", cached: false });
    for (let size = 1; size < 12; size++) {
      let buffer = "";
      const got: ChatEvent[] = [];
      for (let i = 0; i < whole.length; i += size) {
        const read = readEvents(buffer + whole.slice(i, i + size));
        got.push(...read.events);
        buffer = read.rest;
      }
      expect(got, `size ${size}`).toHaveLength(3);
      expect(got[1]).toEqual({ type: "text", text: "한글 답" });
    }
  });

  it("accepts CRLF, ignores comments, unknown events and broken JSON", () => {
    const text = `: ping\r\n\r\ndata: {"type":"nope"}\n\ndata: {oops\n\ndata: {"type":"done","cached":true}\r\n\r\n`;
    expect(readEvents(text)).toEqual({ events: [{ type: "done", cached: true }], rest: "" });
  });
});

function sseResponse(chunks: string[], init: ResponseInit = { status: 200 }): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, init);
}

const request: ChatRequest = { lang: "ko", messages: [{ role: "user", content: "안녕" }] };

describe("zero-width text", () => {
  it("is dropped from the messages to send", () => {
    expect(fitMessages([{ role: "user", content: "\u200b\ufeff" }, { role: "user", content: "hi" }])).toEqual([{ role: "user", content: "hi" }]);
  });
});

describe("streamChat", () => {
  const withFetch = (impl: (input: string, init: RequestInit) => Promise<Response>) => {
    const original = globalThis.fetch;
    globalThis.fetch = ((input: string, init: RequestInit) => impl(input, init)) as typeof fetch;
    return () => {
      globalThis.fetch = original;
    };
  };

  it("posts the request and reports each event, also when one is split across chunks", async () => {
    const seen: { url: string; body: unknown }[] = [];
    const restore = withFetch(async (url, init) => {
      seen.push({ url, body: JSON.parse(String(init.body)) });
      const all = `data: {"type":"status","tool":"get_session"}\n\ndata: {"type":"text","text":"하나"}\n\ndata: {"type":"done","cached":false}\n\n`;
      return sseResponse([all.slice(0, 20), all.slice(20, 75), all.slice(75)]);
    });
    try {
      const events: ChatEvent[] = [];
      const result = await streamChat(request, { onEvent: (event) => events.push(event) });
      expect(result).toEqual({ ok: true });
      expect(events.map((event) => event.type)).toEqual(["status", "text", "done"]);
      expect(seen[0]).toEqual({ url: "/api/chat", body: request });
    } finally {
      restore();
    }
  });

  it("maps statuses to codes", async () => {
    const cases: [number, string | null, string][] = [
      [400, '{"code":"invalid"}', "invalid"],
      [429, '{"code":"rate"}', "rate"],
      [503, '{"code":"budget"}', "budget"],
      [503, "<html>down</html>", "failed"],
      [403, "<html>blocked</html>", "blocked"],
      [429, "Too Many Requests", "rate"],
      [429, null, "rate"],
      [500, null, "failed"],
    ];
    for (const [status, body, code] of cases) {
      const restore = withFetch(async () => new Response(body, { status }));
      try {
        expect(await streamChat(request, { onEvent: () => undefined }), String(status)).toEqual({ ok: false, code });
      } finally {
        restore();
      }
    }
  });

  it("retries a blocked follow-up once with only the last message", async () => {
    const bodies: { messages: unknown[] }[] = [];
    const restore = withFetch(async (_url, init) => {
      bodies.push(JSON.parse(String(init.body)));
      if (bodies.length === 1) return new Response("blocked", { status: 403 });
      return sseResponse([`data: {"type":"text","text":"ok"}\n\ndata: {"type":"done","cached":false}\n\n`]);
    });
    try {
      const events: ChatEvent[] = [];
      const followUp: ChatRequest = { lang: "en", messages: [{ role: "user", content: "a" }, { role: "assistant", content: "169.254.169.254" }, { role: "user", content: "b" }] };
      expect(await streamChat(followUp, { onEvent: (event) => events.push(event) })).toEqual({ ok: true });
      expect(bodies).toHaveLength(2);
      expect(bodies[0].messages).toHaveLength(3);
      expect(bodies[1].messages).toEqual([{ role: "user", content: "b" }]);
      expect(events.map((e) => e.type)).toEqual(["text", "done"]);
    } finally {
      restore();
    }
  });

  it("does not retry a blocked single message, and reports blocked when the retry is blocked too", async () => {
    let calls = 0;
    const restore = withFetch(async () => {
      calls++;
      return new Response("blocked", { status: 403 });
    });
    try {
      expect(await streamChat(request, { onEvent: () => undefined })).toEqual({ ok: false, code: "blocked" });
      expect(calls).toBe(1);
      calls = 0;
      const followUp: ChatRequest = { lang: "en", messages: [{ role: "user", content: "a" }, { role: "assistant", content: "x" }, { role: "user", content: "b" }] };
      expect(await streamChat(followUp, { onEvent: () => undefined })).toEqual({ ok: false, code: "blocked" });
      expect(calls).toBe(2);
    } finally {
      restore();
    }
  });

  it("reports a network failure as offline and a stream that never finishes as failed", async () => {
    let restore = withFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    try {
      expect(await streamChat(request, { onEvent: () => undefined })).toEqual({ ok: false, code: "offline" });
    } finally {
      restore();
    }
    restore = withFetch(async () => sseResponse(['data: {"type":"text","text":"끊김"}\n\n']));
    try {
      expect(await streamChat(request, { onEvent: () => undefined })).toEqual({ ok: false, code: "failed" });
    } finally {
      restore();
    }
  });

  it("reports an error event as failed and a stream that breaks midway as offline", async () => {
    let restore = withFetch(async () => sseResponse(['data: {"type":"error","code":"failed"}\n\n']));
    try {
      expect(await streamChat(request, { onEvent: () => undefined })).toEqual({ ok: false, code: "failed" });
    } finally {
      restore();
    }
    const broken = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"type":"text","text":"a"}\n\n'));
        setTimeout(() => controller.error(new TypeError("network error")), 5);
      },
    });
    restore = withFetch(async () => new Response(broken, { status: 200 }));
    try {
      const events: ChatEvent[] = [];
      expect(await streamChat(request, { onEvent: (event) => events.push(event) })).toEqual({ ok: false, code: "offline" });
      expect(events).toEqual([{ type: "text", text: "a" }]);
    } finally {
      restore();
    }
  });

  it("stops quietly when the caller aborts, keeping what was delivered", async () => {
    const controller = new AbortController();
    const restore = withFetch(async (_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(new TextEncoder().encode('data: {"type":"text","text":"조금"}\n\n'));
          init.signal?.addEventListener("abort", () => stream.error(new DOMException("aborted", "AbortError")));
        },
      });
      return new Response(body, { status: 200 });
    });
    try {
      const events: ChatEvent[] = [];
      const result = await streamChat(request, {
        signal: controller.signal,
        onEvent: (event) => {
          events.push(event);
          controller.abort();
        },
      });
      expect(result).toEqual({ ok: true });
      expect(events).toEqual([{ type: "text", text: "조금" }]);
    } finally {
      restore();
    }
  });
});
