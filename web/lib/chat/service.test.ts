import { afterEach, describe, expect, it, vi } from "vitest";

import { PROMPT_VERSION, type ChatModel, type ModelTurn } from "./agent";
import { LIMITS, handleChat, limitsFromEnv, productionDeps, resetLocalSpend, type ChatDeps } from "./service";
import { MemoryStore, answerKey as rawKey, daysKey } from "./store";
import type { ChatEvent, ChatStore } from "./types";

const NOW = new Date("2026-11-18T10:00:00Z");
const answerKey = (lang: "ko" | "en", question: string) => rawKey(lang, question, daysKey(NOW), PROMPT_VERSION);
const body = (messages: { role: string; content: string }[] = [{ role: "user", content: "What is Bedrock?" }], extra: object = {}) =>
  JSON.stringify({ lang: "en", messages, ...extra });

function deps(over: Partial<ChatDeps> = {}, turns: Partial<ModelTurn>[] = [{}], texts: string[] = ["An answer."]) {
  let i = 0;
  const turn = vi.fn(async ({ onText }: { onText: (t: string) => void }): Promise<ModelTurn> => {
    const n = i++;
    if (texts[n]) onText(texts[n]);
    return { stop: "end_turn", content: [], toolCalls: [], inputTokens: 1000, outputTokens: 200, ...turns[n] };
  });
  const model: ChatModel = { turn };
  const full: ChatDeps = {
    store: new MemoryStore(() => NOW.getTime()),
    model,
    content: {} as never,
    knowledge: async () => "",
    now: () => NOW,
    hashSecret: "s",
    ...over,
  };
  return { deps: full, model: { turn } };
}

async function read(result: Awaited<ReturnType<typeof handleChat>>): Promise<{ text: string; events: ChatEvent[] }> {
  if (result.status !== 200) throw new Error(`status ${result.status}`);
  const text = await new Response(result.stream).text();
  const events = text.split("\n\n").filter(Boolean).map((line) => {
    expect(line.startsWith("data: ")).toBe(true);
    return JSON.parse(line.slice(6)) as ChatEvent;
  });
  return { text, events };
}

afterEach(() => {
  vi.restoreAllMocks();
  resetLocalSpend();
});

describe("handleChat", () => {
  it("rejects a bad body with 400", async () => {
    expect(await handleChat("nope", null, deps().deps)).toEqual({ status: 400, code: "invalid" });
    expect(await handleChat(body([]), null, deps().deps)).toEqual({ status: 400, code: "invalid" });
  });

  it("streams text as data lines and ends with done", async () => {
    const { deps: d } = deps();
    const { text, events } = await read(await handleChat(body(), "1.1.1.1, 2.2.2.2", d));
    expect(text).toBe('data: {"type":"text","text":"An answer."}\n\ndata: {"type":"done","cached":false}\n\n');
    expect(events).toHaveLength(2);
  });

  it("answers 429 on the 21st request in a window", async () => {
    const { deps: d } = deps();
    for (let n = 0; n < LIMITS.perWindow; n++) {
      const result = await handleChat(body([{ role: "user", content: `q${n}` }]), "1.1.1.1, 2.2.2.2", d);
      await read(result);
    }
    expect(await handleChat(body(), "1.1.1.1, 2.2.2.2", d)).toEqual({ status: 429, code: "rate" });
    expect((await handleChat(body(), "3.3.3.3, 2.2.2.2", d)).status).toBe(200);
  });

  it("answers 503 when the day's budget is spent", async () => {
    const { deps: d, model } = deps();
    await d.store.addSpend("2026-11-18", LIMITS.dailyUsd * 1_000_000);
    expect(await handleChat(body(), null, d)).toEqual({ status: 503, code: "budget" });
    expect(model.turn).not.toHaveBeenCalled();
  });

  it("serves a cached answer even when the day's budget is spent", async () => {
    const { deps: d, model } = deps();
    await d.store.addSpend("2026-11-18", LIMITS.dailyUsd * 1_000_000);
    await d.store.rememberAnswer(answerKey("en", "What is Bedrock?"), "Cached text", 100);
    const { events } = await read(await handleChat(body(), null, d));
    expect(events).toEqual([{ type: "text", text: "Cached text" }, { type: "done", cached: true }]);
    expect(model.turn).not.toHaveBeenCalled();
  });

  it("does not serve yesterday's cached answer", async () => {
    const { deps: d, model } = deps();
    await d.store.rememberAnswer(rawKey("en", "What is Bedrock?", daysKey(new Date("2026-11-17T10:00:00Z")), PROMPT_VERSION), "Old text", 100);
    const { events } = await read(await handleChat(body(), null, d));
    expect(events[1]).toEqual({ type: "done", cached: false });
    expect(model.turn).toHaveBeenCalledTimes(1);
  });

  it("does not serve an answer written under an earlier version of the prompt", async () => {
    const { deps: d, model } = deps();
    await d.store.rememberAnswer(rawKey("en", "What is Bedrock?", daysKey(NOW), `${PROMPT_VERSION}-before`), "Old rules", 100);
    const { events } = await read(await handleChat(body(), null, d));
    expect(events).toEqual([{ type: "text", text: "An answer." }, { type: "done", cached: false }]);
    expect(model.turn).toHaveBeenCalledTimes(1);
  });

  it("keeps the budget with a local tally when the store cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = (): never => { throw new Error("dynamo down"); };
    const store: ChatStore = { countRequest: async () => 1, spentToday: broken, addSpend: broken, cachedAnswer: async () => null, rememberAnswer: async () => undefined };
    // 100 million input tokens cost 10 USD
    const { deps: d } = deps({ store }, [{ inputTokens: 100_000_000, outputTokens: 0 }]);
    expect((await read(await handleChat(body(), null, d))).events.at(-1)).toEqual({ type: "done", cached: false });
    expect(await handleChat(body(), null, d)).toEqual({ status: 503, code: "budget" });
    // the next day starts again
    const tomorrow = { ...d, now: () => new Date("2026-11-19T10:00:00Z") };
    expect((await handleChat(body(), null, tomorrow)).status).toBe(200);
  });

  it("counts the tokens a model reported before it threw", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { deps: d } = deps();
    d.model = {
      turn: async ({ onUsage }) => {
        onUsage?.(4000, 0);
        onUsage?.(4000, 120);
        throw new Error("cut off");
      },
    };
    const { events } = await read(await handleChat(body(), null, d));
    expect(events.at(-1)).toEqual({ type: "error", code: "failed" });
    expect(await d.store.spentToday("2026-11-18")).toBe(4000 * 0.1 + 120 * 0.5);
  });

  it("serves a cached answer without calling the model", async () => {
    const { deps: d, model } = deps();
    await d.store.rememberAnswer(answerKey("en", "What is Bedrock?"), "Cached text", 100);
    const { events } = await read(await handleChat(body(), null, d));
    expect(events).toEqual([{ type: "text", text: "Cached text" }, { type: "done", cached: true }]);
    expect(model.turn).not.toHaveBeenCalled();
  });

  it("caches the answer to a first question and then serves it", async () => {
    const { deps: d, model } = deps();
    await read(await handleChat(body(), null, d));
    expect(await d.store.cachedAnswer(answerKey("en", "What is Bedrock?"))).toBe("An answer.");
    const { events } = await read(await handleChat(body(), null, d));
    expect(events[1]).toEqual({ type: "done", cached: true });
    expect(model.turn).toHaveBeenCalledTimes(1);
  });

  it("does not cache follow-up questions", async () => {
    const { deps: d } = deps();
    const messages = [{ role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: "c" }];
    await read(await handleChat(body(messages), null, d));
    expect(await d.store.cachedAnswer(answerKey("en", "c"))).toBeNull();
  });

  it("does not cache, or read the cache, when preferences are set", async () => {
    const { deps: d, model } = deps();
    await d.store.rememberAnswer(answerKey("en", "What is Bedrock?"), "Cached text", 100);
    const prefs = { position: "manager", role: "", industry: "", topics: [], interests: [] };
    const { events } = await read(await handleChat(body(undefined, { prefs }), null, d));
    expect(events[1]).toEqual({ type: "done", cached: false });
    expect(model.turn).toHaveBeenCalledTimes(1);
    const second = deps();
    await read(await handleChat(body(undefined, { prefs }), null, second.deps));
    expect(await second.deps.store.cachedAnswer(answerKey("en", "What is Bedrock?"))).toBeNull();
  });

  it("does not cache an empty answer", async () => {
    const { deps: d } = deps({}, [{}], []);
    await read(await handleChat(body(), null, d));
    expect(await d.store.cachedAnswer(answerKey("en", "What is Bedrock?"))).toBeNull();
  });

  it("does not cache an answer that was produced while a tool failed", async () => {
    const { deps: d } = deps();
    let n = 0;
    d.model = {
      turn: async ({ onText }) => {
        if (n++ === 0) return { stop: "tool_use", content: [], toolCalls: [{ id: "a", name: "get_session", input: { key: "bad" } }], inputTokens: 1, outputTokens: 1 };
        onText("Sorry, I could not look that up.");
        return { stop: "end_turn", content: [], toolCalls: [], inputTokens: 1, outputTokens: 1 };
      },
    };
    const { events } = await read(await handleChat(body(), null, d));
    expect(events.at(-1)).toEqual({ type: "done", cached: false });
    expect(await d.store.cachedAnswer(answerKey("en", "What is Bedrock?"))).toBeNull();
  });

  it("caches only the final turn's text", async () => {
    const { deps: d } = deps();
    let n = 0;
    d.model = {
      turn: async ({ onText }) => {
        if (n++ === 0) {
          onText("Let me search.");
          return { stop: "tool_use", content: [], toolCalls: [{ id: "a", name: "aws_knowledge", input: { query: "bedrock" } }], inputTokens: 1, outputTokens: 1 };
        }
        onText("The answer.");
        return { stop: "end_turn", content: [], toolCalls: [], inputTokens: 1, outputTokens: 1 };
      },
    };
    d.knowledge = async () => "docs text";
    const { events } = await read(await handleChat(body(), null, d));
    expect(events.map((e) => e.type)).toEqual(["text", "status", "reset", "text", "done"]);
    expect(await d.store.cachedAnswer(answerKey("en", "What is Bedrock?"))).toBe("The answer.");
  });

  it("records the spend", async () => {
    const { deps: d } = deps();
    await read(await handleChat(body(), null, d));
    expect(await d.store.spentToday("2026-11-18")).toBe(200); // 1000 * 0.1 + 200 * 0.5
  });

  it("sends an error event, keeps the spend and logs no question text when the model throws", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { deps: d } = deps();
    let n = 0;
    d.model = {
      turn: async ({ onText }) => {
        onText("part");
        if (n++ === 0) return { stop: "tool_use", content: [], toolCalls: [{ id: "a", name: "get_session", input: { key: "bad" } }], inputTokens: 500, outputTokens: 100 };
        throw new Error("boom");
      },
    };
    const { events } = await read(await handleChat(body(), null, d));
    expect(events.at(-1)).toEqual({ type: "error", code: "failed" });
    // the first turn reported 500 in and 100 out, the failed second turn counts as an estimate of its input
    expect(await d.store.spentToday("2026-11-18")).toBeGreaterThan(100 + 500 * 0.1);
    expect(await d.store.cachedAnswer(answerKey("en", "What is Bedrock?"))).toBeNull();
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("boom");
    expect(logged).not.toContain("Bedrock?");
    expect(logged).not.toContain("part");
  });

  it("still answers when the store throws", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = (): never => { throw new Error("dynamo down"); };
    const store: ChatStore = { countRequest: broken, spentToday: broken, addSpend: broken, cachedAnswer: broken, rememberAnswer: broken };
    const { events } = await read(await handleChat(body(), null, deps({ store }).deps));
    expect(events).toEqual([{ type: "text", text: "An answer." }, { type: "done", cached: false }]);
    expect(log).toHaveBeenCalled();
  });

  it("never logs the visitor address", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = (): never => { throw new Error("dynamo down"); };
    const store: ChatStore = { ...new MemoryStore(), countRequest: broken } as unknown as ChatStore;
    await read(await handleChat(body(), "9.9.9.9, 8.8.8.8", deps({ store }).deps));
    expect(log.mock.calls.flat().join(" ")).not.toContain("9.9.9.9");
  });

  it("stops and records the spend when the client goes away", async () => {
    const controller = new AbortController();
    const { deps: d } = deps();
    let turns = 0;
    d.model = {
      turn: async () => {
        turns++;
        controller.abort();
        return { stop: "tool_use", content: [], toolCalls: [{ id: "a", name: "get_session", input: {} }], inputTokens: 1000, outputTokens: 0 };
      },
    };
    const { events } = await read(await handleChat(body(), null, d, controller.signal));
    expect(turns).toBe(1);
    expect(events.some((e) => e.type === "error" || e.type === "done")).toBe(false);
    expect(await d.store.spentToday("2026-11-18")).toBe(100);
  });

  it("closes cleanly when the consumer cancels the stream", async () => {
    const { deps: d } = deps();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    d.model = {
      turn: async ({ onText }) => {
        onText("a");
        await gate;
        onText("b");
        return { stop: "end_turn", content: [], toolCalls: [], inputTokens: 10, outputTokens: 10 };
      },
    };
    const result = await handleChat(body(), null, d);
    if (result.status !== 200) throw new Error("expected a stream");
    const reader = result.stream.getReader();
    await reader.read();
    await reader.cancel();
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(await d.store.spentToday("2026-11-18")).toBeGreaterThan(0);
  });
});

describe("limitsFromEnv", () => {
  it("uses defaults and ignores bad values", () => {
    expect(limitsFromEnv({})).toEqual(LIMITS);
    expect(limitsFromEnv({ CHAT_IP_LIMIT: "5", CHAT_DAILY_BUDGET_USD: "0.5", CHAT_IP_WINDOW_SEC: "x", CHAT_CACHE_TTL_SEC: "-1" })).toEqual({
      ...LIMITS, perWindow: 5, dailyUsd: 0.5,
    });
  });
});

describe("productionDeps", () => {
  it("builds without environment variables, and only once", () => {
    for (const name of ["CHAT_TABLE", "CONTENT_BUCKET", "CHAT_CONTENT_DIR", "CHAT_HASH_SECRET"]) vi.stubEnv(name, "");
    const first = productionDeps();
    expect(first.hashSecret).toBe("");
    expect(productionDeps()).toBe(first);
    vi.unstubAllEnvs();
  });
});
