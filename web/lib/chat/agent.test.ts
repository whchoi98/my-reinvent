import { describe, expect, it, vi } from "vitest";

import { MAX_TOOL_CALLS, runAgent, systemPrompt, type ChatModel, type ModelTurn } from "./agent";
import type { ChatEvent, ChatRequest } from "./types";

type Script = { text?: string; turn: Partial<ModelTurn> };

function fakeModel(script: Script[]) {
  const calls: { system: string; messages: unknown[]; tools: unknown }[] = [];
  const model: ChatModel = {
    async turn({ system, messages, tools, onText }) {
      calls.push({ system, messages: structuredClone(messages), tools });
      const step = script[calls.length - 1];
      if (!step) throw new Error("script ran out");
      if (step.text) onText(step.text);
      return { stop: "end_turn", content: [], toolCalls: [], inputTokens: 10, outputTokens: 5, ...step.turn };
    },
  };
  return { model, calls };
}

const request: ChatRequest = { lang: "ko", messages: [{ role: "user", content: "hello" }] };
const toolTurn = (...names: string[]): Script => ({
  turn: {
    stop: "tool_use",
    content: [{ type: "tool_use", id: "t", name: names[0] }],
    toolCalls: names.map((name, i) => ({ id: `id${i}`, name, input: { n: i } })),
  },
});

function run(script: Script[], extra: Partial<Parameters<typeof runAgent>[0]> = {}) {
  const fake = fakeModel(script);
  const events: ChatEvent[] = [];
  const runTool = vi.fn(async (name: string) => `result:${name}`);
  const promise = runAgent({ model: fake.model, request, today: "2026-11-18", runTool, emit: (e) => events.push(e), ...extra });
  return { ...fake, events, runTool, promise };
}

describe("runAgent", () => {
  it("answers without tools and streams the text", async () => {
    const r = run([{ text: "hi there", turn: {} }]);
    expect(await r.promise).toEqual({ answer: "hi there", inputTokens: 10, outputTokens: 5 });
    expect(r.events).toEqual([{ type: "text", text: "hi there" }]);
    expect(r.runTool).not.toHaveBeenCalled();
    expect(r.calls[0].tools).not.toBeNull();
  });

  it("runs a tool, then passes the assistant blocks and the tool result to the next turn", async () => {
    const r = run([toolTurn("search_sessions"), { text: "done", turn: {} }]);
    const out = await r.promise;
    expect(out.answer).toBe("done");
    expect(r.events).toEqual([{ type: "status", tool: "search_sessions" }, { type: "text", text: "done" }]);
    expect(r.runTool).toHaveBeenCalledWith("search_sessions", { n: 0 });
    expect(r.calls[1].messages).toEqual([
      { role: "user", content: "hello" },
      { role: "assistant", content: [{ type: "tool_use", id: "t", name: "search_sessions" }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "id0", content: "result:search_sessions" }] },
    ]);
  });

  it("passes the assistant content blocks through unchanged", async () => {
    const block = { type: "tool_use", id: "x", name: "get_session", input: { key: "2026-AIM300" }, extra: 1 };
    const script = toolTurn("get_session");
    script.turn.content = [block];
    const fake = fakeModel([script, { turn: {} }]);
    await runAgent({ model: fake.model, request, today: "d", runTool: async () => "r", emit: () => undefined });
    expect((fake.calls[1].messages[1] as { content: unknown[] }).content[0]).toEqual(block);
  });

  it("runs two tools of one turn together", async () => {
    const r = run([toolTurn("search_sessions", "search_whats_new"), { turn: {} }]);
    await r.promise;
    expect(r.runTool).toHaveBeenCalledTimes(2);
    expect(r.events.filter((e) => e.type === "status")).toHaveLength(2);
    const results = (r.calls[1].messages[2] as { content: { tool_use_id: string }[] }).content;
    expect(results.map((c) => c.tool_use_id)).toEqual(["id0", "id1"]);
  });

  it("stops offering tools after the call limit and refuses calls over it", async () => {
    const names = Array.from({ length: MAX_TOOL_CALLS + 1 }, () => "search_sessions");
    const r = run([toolTurn(...names), { text: "x", turn: {} }]);
    await r.promise;
    expect(r.runTool).toHaveBeenCalledTimes(MAX_TOOL_CALLS);
    expect(r.calls[1].tools).toBeNull();
    const results = (r.calls[1].messages[2] as { content: { content: string }[] }).content;
    expect(results[MAX_TOOL_CALLS].content).toBe('{"error":"tool call limit reached"}');
  });

  it("keeps offering tools below the limit", async () => {
    const r = run([toolTurn("get_session"), toolTurn("get_session"), { turn: {} }]);
    await r.promise;
    expect(r.calls[1].tools).not.toBeNull();
    expect(r.calls[2].tools).not.toBeNull();
  });

  it("passes an unknown tool to runTool without a status event or an exception", async () => {
    const r = run([toolTurn("rm_rf"), { turn: {} }]);
    await r.promise;
    expect(r.runTool).toHaveBeenCalledWith("rm_rf", { n: 0 });
    expect(r.events.some((e) => e.type === "status")).toBe(false);
  });

  it("throws when the model stops for another reason", async () => {
    await expect(run([{ turn: { stop: "other" } }]).promise).rejects.toThrow(/stopped/);
  });

  it("throws after 8 turns", async () => {
    const r = run(Array.from({ length: 9 }, () => toolTurn("get_session")));
    await expect(r.promise).rejects.toThrow(/turns/);
    expect(r.calls).toHaveLength(8);
  });

  it("sums tokens over turns and reports each turn", async () => {
    const onUsage = vi.fn();
    const r = run([toolTurn("get_session"), { turn: { inputTokens: 7, outputTokens: 3 } }], { onUsage });
    expect(await r.promise).toMatchObject({ inputTokens: 17, outputTokens: 8 });
    expect(onUsage).toHaveBeenCalledTimes(2);
  });

  it("stops before the next turn when aborted", async () => {
    const controller = new AbortController();
    const r = run([toolTurn("get_session"), { text: "never", turn: {} }], { signal: controller.signal });
    r.runTool.mockImplementation(async () => {
      controller.abort();
      return "r";
    });
    const out = await r.promise;
    expect(r.calls).toHaveLength(1);
    expect(out.inputTokens).toBe(10);
  });

  it("does not run tools when aborted during the turn", async () => {
    const controller = new AbortController();
    const fake = fakeModel([toolTurn("get_session")]);
    const model: ChatModel = { turn: async (a) => { const t = await fake.model.turn(a); controller.abort(); return t; } };
    const runTool = vi.fn(async () => "r");
    await runAgent({ model, request, today: "d", runTool, emit: () => undefined, signal: controller.signal });
    expect(runTool).not.toHaveBeenCalled();
  });
});

describe("systemPrompt", () => {
  it("states the language, the date and the event", () => {
    expect(systemPrompt("ko", "2026-11-18")).toContain("Korean");
    expect(systemPrompt("en", "2026-11-18")).toContain("in English");
    expect(systemPrompt("en", "2026-11-18")).toContain("Today is 2026-11-18");
    expect(systemPrompt("en", "2026-11-18")).toContain("November 30 to December 4, 2026");
    expect(systemPrompt("en", "2026-11-18")).not.toContain("preferences");
  });

  it("includes the preferences when given", () => {
    const prompt = systemPrompt("ko", "2026-11-18", { position: "manager", role: "data-engineer", industry: "finance", topics: ["analytics"], interests: ["cost"] });
    for (const word of ["manager", "data-engineer", "finance", "analytics", "cost"]) expect(prompt).toContain(word);
  });
});
