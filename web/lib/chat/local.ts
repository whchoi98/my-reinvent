import type { ChatMessage } from "./types";
import { isBlankText } from "./validate";

export type View = { w: number; h: number };
export type Box = { x: number; y: number; w: number; h: number };
export type SavedBox = Box & { big: boolean };

export const MIN_W = 320;
export const MIN_H = 360;
export const KEY_STEP = 16;
/** Below this width the window fills the screen and cannot be moved, resized or enlarged. */
export const FULL_SCREEN_BELOW = 600;
const EDGE = 16;
const MAX_STORED = 30;

const between = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));

/** The box moved and shrunk until it lies inside the viewport. */
export function clampBox(box: Box, view: View): Box {
  const w = Math.min(Math.max(box.w, Math.min(MIN_W, view.w)), view.w);
  const h = Math.min(Math.max(box.h, Math.min(MIN_H, view.h)), view.h);
  return { w, h, x: between(box.x, 0, view.w - w), y: between(box.y, 0, view.h - h) };
}

/** 400 by 560 in the bottom right corner, or smaller on a small screen. */
export function defaultBox(view: View): Box {
  const w = Math.min(400, view.w - 2 * EDGE);
  const h = Math.min(560, view.h - 2 * EDGE);
  return clampBox({ w, h, x: view.w - w - EDGE, y: view.h - h - EDGE }, view);
}

/** The enlarged window: up to 880 wide and 86% of the height, in the middle. */
export function bigBox(view: View): Box {
  const w = Math.min(880, view.w - 2 * EDGE);
  const h = Math.round(view.h * 0.86);
  return clampBox({ w, h, x: Math.round((view.w - w) / 2), y: Math.round((view.h - h) / 2) }, view);
}

/** The box after the grip moved by (dx, dy); the top left corner stays where it is. */
export function resizeBox(start: Box, dx: number, dy: number, view: View): Box {
  return clampBox(
    { x: start.x, y: start.y, w: between(start.w + dx, MIN_W, view.w - start.x), h: between(start.h + dy, MIN_H, view.h - start.y) },
    view,
  );
}

export function parseBox(raw: string | null): SavedBox | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const { x, y, w, h, big } = value;
    if (![x, y, w, h].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
    return { x: x as number, y: y as number, w: w as number, h: h as number, big: big === true };
  } catch {
    return null;
  }
}

/** Stored messages: valid ones only, the latest 30. */
export function parseMessages(raw: string | null): ChatMessage[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const messages = value.filter(
      (item): item is ChatMessage =>
        !!item && typeof item === "object" && ((item as ChatMessage).role === "user" || (item as ChatMessage).role === "assistant") &&
        typeof (item as ChatMessage).content === "string" && !isBlankText((item as ChatMessage).content),
    );
    return messages.slice(-MAX_STORED).map(({ role, content }) => ({ role, content }));
  } catch {
    return [];
  }
}

const BOX_KEY = "ri.chat.box";
const MESSAGES_KEY = "ri.chat.messages";

// Storage can be blocked or full; the window and the conversation then last for this visit only.
export function loadBox(): SavedBox | null {
  try {
    return parseBox(window.localStorage.getItem(BOX_KEY));
  } catch {
    return null;
  }
}

export function saveBox(box: SavedBox): void {
  try {
    window.localStorage.setItem(BOX_KEY, JSON.stringify(box));
  } catch {
    // Nothing to remember.
  }
}

export function loadMessages(): ChatMessage[] {
  try {
    return parseMessages(window.sessionStorage.getItem(MESSAGES_KEY));
  } catch {
    return [];
  }
}

export function saveMessages(messages: ChatMessage[]): void {
  try {
    if (messages.length === 0) window.sessionStorage.removeItem(MESSAGES_KEY);
    else window.sessionStorage.setItem(MESSAGES_KEY, JSON.stringify(messages.slice(-MAX_STORED)));
  } catch {
    // Nothing to remember.
  }
}
