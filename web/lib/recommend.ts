import { compareText, firstSlot } from "./filters";
import type { IndexSession } from "./types";

export const POSITIONS = ["exec", "manager", "practitioner", "beginner"] as const;
export type Position = (typeof POSITIONS)[number];
export type Prefs = { position: Position | ""; role: string; industry: string; topics: string[]; interests: string[] };
export const EMPTY_PREFS: Prefs = { position: "", role: "", industry: "", topics: [], interests: [] };

export type WhyKind = "level" | "type" | "role" | "industry" | "topic" | "interest";
export type Why = { kind: WhyKind; values: string[] };
export type Ranked = { session: IndexSession; score: number; why: Why[] };

/** What each position favours: session levels and session types. */
export const POSITION: Record<Position, { levels: number[]; types: string[] }> = {
  exec: { levels: [100, 200], types: ["breakout-session", "lightning-talk"] },
  manager: { levels: [200, 300], types: ["breakout-session", "chalk-talk"] },
  practitioner: { levels: [300, 400], types: ["workshop", "builders-session", "chalk-talk", "code-talk"] },
  beginner: { levels: [100, 200], types: ["workshop", "breakout-session"] },
};

const WEIGHT = { level: 2, type: 1, role: 3, industry: 3, topic: 2, interest: 2 };

export function hasPrefs(prefs: Prefs): boolean {
  return Boolean(prefs.position || prefs.role || prefs.industry || prefs.topics.length || prefs.interests.length);
}

export function scoreSession(session: IndexSession, prefs: Prefs): { score: number; why: Why[] } {
  let score = 0;
  const why: Why[] = [];
  const add = (kind: WhyKind, values: string[], weight: number) => {
    if (!values.length) return;
    score += weight * values.length;
    why.push({ kind, values });
  };
  const position = prefs.position ? POSITION[prefs.position] : null;
  if (position && session.level !== null && position.levels.includes(session.level)) add("level", [String(session.level)], WEIGHT.level);
  if (position && session.type !== null && position.types.includes(session.type)) add("type", [session.type], WEIGHT.type);
  if (prefs.role && session.roles.includes(prefs.role)) add("role", [prefs.role], WEIGHT.role);
  if (prefs.industry && session.industries.includes(prefs.industry)) add("industry", [prefs.industry], WEIGHT.industry);
  add("topic", session.topics.filter((topic) => prefs.topics.includes(topic)), WEIGHT.topic);
  add("interest", session.interests.filter((interest) => prefs.interests.includes(interest)), WEIGHT.interest);
  return { score, why };
}

/** Sessions with a score above zero, best first; ties go to the earlier slot, then the key. */
export function rank(sessions: IndexSession[], prefs: Prefs): Ranked[] {
  if (!hasPrefs(prefs)) return [];
  const time = (session: IndexSession) => {
    const slot = firstSlot(session);
    return slot ? slot.date + slot.start : "9999";
  };
  return sessions
    .map((session) => ({ session, ...scoreSession(session, prefs) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || compareText(time(a.session), time(b.session)) || compareText(a.session.key, b.session.key));
}
