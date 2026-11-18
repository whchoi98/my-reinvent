import type { Prefs } from "@/lib/recommend";
import type { Lang } from "@/lib/site";

export type ChatRole = "user" | "assistant";
export type ChatMessage = { role: ChatRole; content: string };
export type ChatRequest = { lang: Lang; messages: ChatMessage[]; prefs?: Prefs };
export type ToolName = "search_sessions" | "get_session" | "search_whats_new" | "aws_knowledge";
export type ChatEvent =
  | { type: "status"; tool: ToolName }
  | { type: "text"; text: string }
  | { type: "reset" }
  | { type: "done"; cached: boolean }
  | { type: "error"; code: "failed" };
export type ChatErrorCode = "invalid" | "rate" | "budget";

export interface ChatStore {
  /** Adds one request for this visitor in this time window and returns the count so far. */
  countRequest(visitor: string, window: number, ttlSec: number): Promise<number>;
  /** Micro-dollars spent on the model today (UTC day, "2026-11-18"). */
  spentToday(day: string): Promise<number>;
  addSpend(day: string, microUsd: number): Promise<void>;
  cachedAnswer(key: string): Promise<string | null>;
  rememberAnswer(key: string, answer: string, ttlSec: number): Promise<void>;
}
