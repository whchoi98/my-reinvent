import type { ChatErrorCode, ChatEvent, ChatMessage, ChatRequest } from "./types";

export type ChatFailure = ChatErrorCode | "failed" | "blocked" | "offline";
export type StreamResult = { ok: true } | { ok: false; code: ChatFailure };

const MAX_MESSAGES = 8;
const LIMIT: Record<ChatMessage["role"], number> = { user: 1000, assistant: 1500 };
const encoder = new TextEncoder();

const size = (messages: ChatMessage[]) => encoder.encode(JSON.stringify(messages)).length;

/**
 * The messages to send: trimmed, cut to the server's limits, at most 8, and small enough for the body
 * limit. The oldest go first; the last message always stays.
 */
export function fitMessages(messages: ChatMessage[], maxBytes = 6500): ChatMessage[] {
  const cut: ChatMessage[] = [];
  for (const message of messages) {
    const content = [...message.content.trim()].slice(0, LIMIT[message.role]).join("");
    if (content) cut.push({ role: message.role, content });
  }
  const kept = cut.slice(-MAX_MESSAGES);
  while (kept.length > 1 && size(kept) > maxBytes) kept.shift();
  return kept;
}

const TOOLS = ["search_sessions", "get_session", "search_whats_new", "aws_knowledge"];

function parseEvent(data: string): ChatEvent | null {
  try {
    const value = JSON.parse(data) as Record<string, unknown>;
    if (value.type === "status" && typeof value.tool === "string" && TOOLS.includes(value.tool)) return value as ChatEvent;
    if (value.type === "text" && typeof value.text === "string") return value as ChatEvent;
    if (value.type === "done" && typeof value.cached === "boolean") return value as ChatEvent;
    if (value.type === "error" && value.code === "failed") return value as ChatEvent;
  } catch {
    // A broken event is skipped.
  }
  return null;
}

/** The whole events in the buffer (`data: <JSON>` and a blank line) and the unfinished rest. */
export function readEvents(buffer: string): { events: ChatEvent[]; rest: string } {
  const parts = buffer.replace(/\r\n/g, "\n").split("\n\n");
  const rest = parts.pop() ?? "";
  const events: ChatEvent[] = [];
  for (const part of parts) {
    const data = part
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    const event = data ? parseEvent(data) : null;
    if (event) events.push(event);
  }
  return { events, rest };
}

const KNOWN: string[] = ["invalid", "rate", "budget"];

async function failure(response: Response): Promise<StreamResult> {
  if (response.status === 403) return { ok: false, code: "blocked" };
  if (response.status === 400 || response.status === 429 || response.status === 503) {
    try {
      const body = (await response.json()) as { code?: unknown };
      if (typeof body.code === "string" && KNOWN.includes(body.code)) return { ok: false, code: body.code as ChatErrorCode };
    } catch {
      // Not the server's own answer.
    }
  }
  return { ok: false, code: "failed" };
}

/**
 * Asks /api/chat and reports each event as it arrives. An abort by the caller ends quietly with
 * `{ ok: true }`; the caller knows it aborted and keeps the text it already got.
 */
export async function streamChat(
  request: ChatRequest,
  handlers: { onEvent(event: ChatEvent): void; signal?: AbortSignal },
): Promise<StreamResult> {
  const { onEvent, signal } = handlers;
  let failed = false;
  let done = false;
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
      signal,
    });
    if (!response.ok) return await failure(response);
    if (!response.body) return { ok: false, code: "failed" };
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done: finished } = await reader.read();
      if (finished) break;
      const read = readEvents(buffer + decoder.decode(value, { stream: true }));
      buffer = read.rest;
      for (const event of read.events) {
        if (event.type === "error") failed = true;
        if (event.type === "done") done = true;
        onEvent(event);
      }
    }
  } catch {
    if (signal?.aborted) return { ok: true };
    return { ok: false, code: "offline" };
  }
  return done && !failed ? { ok: true } : { ok: false, code: "failed" };
}
