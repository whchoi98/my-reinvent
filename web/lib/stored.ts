import { EMPTY_PREFS, POSITIONS, type Position, type Prefs } from "./recommend";
import { KEY_PATTERN } from "./site";

/** More pins than anyone keeps; only a guard against a runaway stored value. */
export const MAX_PINS = 500;
const MAX_TAGS = 60;
const MAX_TEXT = 80;

const text = (value: unknown): string => (typeof value === "string" ? value.slice(0, MAX_TEXT) : "");
const tags = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.length <= MAX_TEXT))].slice(0, MAX_TAGS)
    : [];
const empty = (): Prefs => ({ ...EMPTY_PREFS, topics: [], interests: [] });

/** Preferences as stored in the browser. Anything unexpected falls back to "not set". */
export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return empty();
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (!value || typeof value !== "object") return empty();
    const position = (POSITIONS as readonly string[]).includes(text(value.position)) ? (value.position as Position) : "";
    return { position, role: text(value.role), industry: text(value.industry), topics: tags(value.topics), interests: tags(value.interests) };
  } catch {
    return empty();
  }
}

/** Pinned session keys as stored in the browser: valid keys only, without duplicates. */
export function parsePins(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const keys = value.filter((item): item is string => typeof item === "string" && KEY_PATTERN.test(item));
    return [...new Set(keys)].slice(0, MAX_PINS);
  } catch {
    return [];
  }
}
