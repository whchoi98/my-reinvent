import { afterEach, describe, expect, it, vi } from "vitest";

import { CHAT_MODEL, bedrockModel, chatModelFromEnv } from "./bedrock";

function fakeClient(message: object, texts: string[] = []) {
  const stream = vi.fn((_params: Record<string, unknown>, _options?: { signal?: AbortSignal }) => {
    let handler: (text: string) => void = () => undefined;
    return {
      on: (event: string, fn: (text: string) => void) => { if (event === "text") handler = fn; },
      currentMessage: undefined,
      finalMessage: async () => { texts.forEach(handler); return message; },
    };
  });
  return { stream, client: { messages: { stream } } as never };
}

const base = { content: [], stop_reason: "end_turn", usage: { input_tokens: 12, output_tokens: 3 } };
const args = { system: "sys", messages: [{ role: "user", content: "hi" }], tools: [{ name: "get_session", description: "d", input_schema: {} }] as never };

afterEach(() => vi.restoreAllMocks());

describe("bedrockModel", () => {
  it("sends the fixed request parameters with tools allowed", async () => {
    const { stream, client } = fakeClient(base);
    await bedrockModel("ap-northeast-2", undefined, client).turn({ ...args, allowTools: true, onText: () => undefined });
    const params = stream.mock.calls[0][0];
    expect(params).toMatchObject({ model: CHAT_MODEL, max_tokens: 1500, system: "sys", thinking: { type: "disabled" }, output_config: { effort: "low" } });
    expect(params.tools).toEqual(args.tools);
    expect(params).not.toHaveProperty("tool_choice");
  });

  it("keeps the tools and sets tool_choice none when tools are not allowed", async () => {
    const { stream, client } = fakeClient(base);
    await bedrockModel("r", undefined, client).turn({ ...args, allowTools: false, onText: () => undefined });
    expect(stream.mock.calls[0][0]).toMatchObject({ tools: args.tools, tool_choice: { type: "none" } });
  });

  it("passes the abort signal to the SDK call", async () => {
    const { stream, client } = fakeClient(base);
    const signal = new AbortController().signal;
    await bedrockModel("r", undefined, client).turn({ ...args, allowTools: true, onText: () => undefined, signal });
    expect(stream.mock.calls[0][1]?.signal).toBe(signal);
  });

  it("maps the stop reasons, usage, tool calls and streamed text", async () => {
    const onText = vi.fn();
    const blocks = [{ type: "text", text: "a" }, { type: "tool_use", id: "t1", name: "get_session", input: { key: "k" } }];
    const tool = await bedrockModel("r", undefined, fakeClient({ ...base, content: blocks, stop_reason: "tool_use" }, ["a", "b"]).client).turn({ ...args, allowTools: true, onText });
    expect(tool).toEqual({
      stop: "tool_use", content: blocks, toolCalls: [{ id: "t1", name: "get_session", input: { key: "k" } }],
      inputTokens: 12, outputTokens: 3, stopReason: "tool_use",
    });
    expect(onText.mock.calls).toEqual([["a"], ["b"]]);
    const end = await bedrockModel("r", undefined, fakeClient(base).client).turn({ ...args, allowTools: true, onText });
    expect(end.stop).toBe("end_turn");
    const other = await bedrockModel("r", undefined, fakeClient({ ...base, stop_reason: "max_tokens" }).client).turn({ ...args, allowTools: true, onText });
    expect(other).toMatchObject({ stop: "other", stopReason: "max_tokens" });
  });
});

describe("chatModelFromEnv", () => {
  it("uses the default, accepts a Haiku 5.5 id and ignores anything else with one log line", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(chatModelFromEnv(undefined)).toBe(CHAT_MODEL);
    expect(chatModelFromEnv("apac.anthropic.claude-haiku-5-5")).toBe("apac.anthropic.claude-haiku-5-5");
    expect(log).not.toHaveBeenCalled();
    expect(chatModelFromEnv("global.anthropic.claude-opus-5")).toBe(CHAT_MODEL);
    expect(log).toHaveBeenCalledTimes(1);
  });
});

describe("bedrockModel usage reporting", () => {
  function eventClient(events: object[], outcome: "ok" | "throw", current?: object, texts: string[] = []) {
    const handlers: Record<string, (...a: never[]) => void> = {};
    const stream = {
      on: (event: string, fn: (...a: never[]) => void) => { handlers[event] = fn; },
      get currentMessage() { return current; },
      finalMessage: async () => {
        events.forEach((e) => handlers.streamEvent?.(e as never, {} as never));
        texts.forEach((text) => handlers.text?.(text as never));
        if (outcome === "throw") throw new Error("aborted");
        return base;
      },
    };
    return { messages: { stream: () => stream } } as never;
  }
  const start = { type: "message_start", message: { usage: { input_tokens: 4000, output_tokens: 1 } } };
  const delta = (out: number, input: number | null = null) => ({ type: "message_delta", delta: {}, usage: { input_tokens: input, output_tokens: out } });

  it("reports the input at message_start and the output on each message_delta", async () => {
    const onUsage = vi.fn();
    await bedrockModel("r", undefined, eventClient([start, delta(50), delta(120)], "ok")).turn({ ...args, allowTools: true, onText: () => undefined, onUsage });
    expect(onUsage.mock.calls).toEqual([[4000, 1], [4000, 50], [4000, 120]]);
  });

  it("reports the current message usage when the call throws", async () => {
    const onUsage = vi.fn();
    const client = eventClient([start], "throw", { usage: { input_tokens: 4000, output_tokens: 77 } });
    await expect(bedrockModel("r", undefined, client).turn({ ...args, allowTools: true, onText: () => undefined, onUsage })).rejects.toThrow("aborted");
    expect(onUsage.mock.calls.at(-1)).toEqual([4000, 77]);
  });

  it("counts the text already streamed when a turn is cut off before its output count arrives", async () => {
    // The API tells the output tokens only at the end of a message; a visitor who leaves earlier still got the text.
    const onUsage = vi.fn();
    const client = eventClient([start], "throw", { usage: { input_tokens: 4000, output_tokens: 1 } }, ["가".repeat(200), "나".repeat(100)]);
    await expect(bedrockModel("r", undefined, client).turn({ ...args, allowTools: true, onText: () => undefined, onUsage })).rejects.toThrow("aborted");
    expect(onUsage.mock.calls.at(-1)).toEqual([4000, 300]);
  });

  it("never counts more output than a turn may produce", async () => {
    const onUsage = vi.fn();
    const client = eventClient([start], "throw", { usage: { input_tokens: 4000, output_tokens: 1 } }, ["x".repeat(9000)]);
    await expect(bedrockModel("r", undefined, client).turn({ ...args, allowTools: true, onText: () => undefined, onUsage })).rejects.toThrow("aborted");
    expect(onUsage.mock.calls.at(-1)).toEqual([4000, 1500]);
  });
});
