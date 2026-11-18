import { describe, expect, it } from "vitest";

import { fitMessages, readEvents, streamChat } from "./client";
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
