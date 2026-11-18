import { parsePrefs } from "@/lib/stored";
import { isLang } from "@/lib/site";

import type { ChatMessage, ChatRequest } from "./types";

export const MAX_BODY_BYTES = 7000;
export const MAX_MESSAGES = 8;
export const MAX_USER_CHARS = 1000;
export const MAX_ASSISTANT_CHARS = 1500;

/** Validates the request body text. Returns null when the shape is wrong or the body is too large. */
export function parseChatRequest(raw: string): ChatRequest | null {
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  if (typeof body.lang !== "string" || !isLang(body.lang)) return null;
  if (!Array.isArray(body.messages) || body.messages.length === 0) return null;

  const messages: ChatMessage[] = [];
  for (const item of body.messages) {
    if (!item || typeof item !== "object") return null;
    const { role, content } = item as Record<string, unknown>;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return null;
    const trimmed = content.trim();
    if (trimmed.length === 0) return null;
    messages.push({ role, content: trimmed.slice(0, role === "user" ? MAX_USER_CHARS : MAX_ASSISTANT_CHARS) });
  }
  if (messages[messages.length - 1].role !== "user") return null;

  let kept = messages.slice(-MAX_MESSAGES);
  if (kept[0].role === "assistant") kept = kept.slice(1);

  const request: ChatRequest = { lang: body.lang, messages: kept };
  if (body.prefs !== undefined && body.prefs !== null) {
    const prefs = parsePrefs(JSON.stringify(body.prefs));
    request.prefs = prefs;
  }
  return request;
}

/**
 * The visitor's address from X-Forwarded-For. CloudFront appends the real visitor address and the ALB appends the
 * CloudFront address, so the visitor is second from the end. Anything before that can be forged.
 */
export function clientIp(forwardedFor: string | null): string {
  const parts = (forwardedFor ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return "unknown";
  return parts.length === 1 ? parts[0] : parts[parts.length - 2];
}
