import { toMinutes } from "./format";
import type { Ranked } from "./recommend";
import { travelMinutes } from "./travel";
import type { IndexSession, Slot } from "./types";

export type AgendaItem = { session: IndexSession; slot: Slot; pinned: boolean; travelMin: number };
export type AgendaDay = { date: string; items: AgendaItem[] };
export type Agenda = { days: AgendaDay[]; conflicts: IndexSession[]; filled: number };

export const MAX_PER_DAY = 6;

/** True when the slot neither overlaps a placed slot nor leaves too little time to get there. */
export function fits(slot: Slot, placed: Slot[]): boolean {
  const start = toMinutes(slot.start), end = toMinutes(slot.end);
  return placed.every((other) => {
    if (other.date !== slot.date) return true;
    const gap = travelMinutes(slot.venue, other.venue);
    return end + gap <= toMinutes(other.start) || toMinutes(other.end) + gap <= start;
  });
}

/**
 * Pinned sessions go in first (the ones with the fewest time slots before the others), each in its
 * first slot that fits. With `fill`, ranked sessions take the remaining time, best score first.
 */
export function buildAgenda(
  sessions: IndexSession[],
  options: { pins: ReadonlySet<string>; ranked: Ranked[]; fill: boolean; maxPerDay?: number },
): Agenda {
  const maxPerDay = options.maxPerDay ?? MAX_PER_DAY;
  const placed: { session: IndexSession; slot: Slot; pinned: boolean }[] = [];
  const conflicts: IndexSession[] = [];
  const taken = () => placed.map((item) => item.slot);
  const stamp = (session: IndexSession) => session.times[0].date + session.times[0].start;

  const pinned = sessions
    .filter((session) => options.pins.has(session.key) && session.times.length > 0)
    .sort((a, b) => a.times.length - b.times.length || stamp(a).localeCompare(stamp(b)) || a.key.localeCompare(b.key));
  for (const session of pinned) {
    const slot = session.times.find((candidate) => fits(candidate, taken()));
    if (slot) placed.push({ session, slot, pinned: true });
    else conflicts.push(session);
  }

  let filled = 0;
  if (options.fill) {
    const perDay = new Map<string, number>();
    for (const item of placed) perDay.set(item.slot.date, (perDay.get(item.slot.date) ?? 0) + 1);
    const seen = new Set(placed.map((item) => item.session.key));
    for (const { session } of options.ranked) {
      if (options.pins.has(session.key) || seen.has(session.key)) continue;
      const slot = session.times.find((candidate) => (perDay.get(candidate.date) ?? 0) < maxPerDay && fits(candidate, taken()));
      if (!slot) continue;
      placed.push({ session, slot, pinned: false });
      seen.add(session.key);
      perDay.set(slot.date, (perDay.get(slot.date) ?? 0) + 1);
      filled += 1;
    }
  }

  const byDate = new Map<string, typeof placed>();
  for (const item of placed) byDate.set(item.slot.date, [...(byDate.get(item.slot.date) ?? []), item]);
  const days = [...byDate.keys()].sort().map((date) => {
    const items = byDate.get(date)!.sort((a, b) => a.slot.start.localeCompare(b.slot.start));
    return { date, items: items.map((item, index) => ({
      ...item, travelMin: index === 0 ? 0 : travelMinutes(items[index - 1].slot.venue, item.slot.venue),
    })) };
  });
  return { days, conflicts, filled };
}
