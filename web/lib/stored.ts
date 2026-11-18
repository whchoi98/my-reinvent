import { EMPTY_PREFS, POSITIONS, type Position, type Prefs } from "./recommend";
import { KEY_PATTERN } from "./site";

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, 60) : [];
const string = (value: unknown): string => (typeof value === "string" ? value.slice(0, 80) : "");

/** Preferences as stored in the browser. Anything unexpected falls back to "not set". */
export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return EMPTY_PREFS;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (!value || typeof value !== "object") return EMPTY_PREFS;
    const position = (POSITIONS as readonly string[]).includes(string(value.position)) ? (value.position as Position) : "";
    return { position, role: string(value.role), industry: string(value.industry),
      topics: strings(value.topics), interests: strings(value.interests) };
  } catch {
    return EMPTY_PREFS;
  }
}

/** Pinned session keys as stored in the browser, without duplicates. */
export function parsePins(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return [...new Set(strings(value).filter((key) => KEY_PATTERN.test(key)))];
  } catch {
    return [];
  }
}
