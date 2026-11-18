import type { Prefs } from "@/lib/recommend";
import { parsePrefs } from "@/lib/stored";
import { isLang } from "@/lib/site";

import type { ChatMessage, ChatRequest } from "./types";

export const MAX_BODY_BYTES = 7000;
export const MAX_MESSAGES = 8;
export const MAX_USER_CHARS = 1000;
export const MAX_ASSISTANT_CHARS = 1500;

const INVISIBLE = /[\s\u200b\u200c\u200d\ufeff]/gu;

/** True when the text has nothing left once whitespace and zero-width characters are removed. */
export const isBlankText = (text: string): boolean => text.replace(INVISIBLE, "").length === 0;

/** Prefs that are missing, malformed or empty after filtering count as not set. */
function readPrefs(value: unknown): Prefs | undefined {
  if (value === undefined || value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  try {
    const prefs = parsePrefs(JSON.stringify(value));
    const empty = !prefs.position && !prefs.role && !prefs.industry && prefs.topics.length === 0 && prefs.interests.length === 0;
    return empty ? undefined : prefs;
  } catch {
    return undefined;
  }
}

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
    if (isBlankText(trimmed)) return null;
    const limit = role === "user" ? MAX_USER_CHARS : MAX_ASSISTANT_CHARS;
    messages.push({ role, content: Array.from(trimmed).slice(0, limit).join("") });
  }
  if (messages[messages.length - 1].role !== "user") return null;

  let kept = messages.slice(-MAX_MESSAGES);
  while (kept.length > 0 && kept[0].role === "assistant") kept = kept.slice(1);

  const request: ChatRequest = { lang: body.lang, messages: kept };
  const prefs = readPrefs(body.prefs);
  if (prefs) request.prefs = prefs;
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
  return ipv6Prefix(unmapIpv4(parts.length === 1 ? parts[0] : parts[parts.length - 2]));
}

/** An IPv4-mapped IPv6 address (::ffff:1.2.3.4 or ::ffff:102:304) is that IPv4 address. */
function unmapIpv4(address: string): string {
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (dotted) return dotted[1];
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address);
  if (hex) {
    const high = parseInt(hex[1], 16);
    const low = parseInt(hex[2], 16);
    return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  }
  return address;
}

/** IPv6 addresses collapse to their /64 prefix (first four groups) so rotating inside one prefix does not help. */
function ipv6Prefix(address: string): string {
  if (!address.includes(":")) return address;
  const [head, tail] = address.toLowerCase().split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups = tail === undefined ? front : [...front, ...Array<string>(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back];
  if (groups.length < 4) return address;
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}
