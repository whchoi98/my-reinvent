import type { AgendaDay } from "./agenda";
import { toMinutes } from "./format";
import { travelMinutes } from "./travel";
import type { IndexSession, Slot } from "./types";
import { type Mode, type Venue, travelMode, venueById } from "./venues";

/** The low end of AWS's advice of 30 to 45 minutes between venues. */
export const ADVISED_MIN = 30;
/** Slack over our own estimate of the travel time. */
export const MARGIN_MIN = 10;

/** `pinned`: saved by the visitor, as opposed to recommended by the agenda to fill free time. */
export type Stop = { order: number; session: IndexSession; slot: Slot; venue: Venue | null; pinned: boolean };
export type Leg = { from: Stop; to: Stop; gapMin: number; needMin: number; tight: boolean; mode: Mode };
export type DayRoute = { date: string; stops: Stop[]; legs: Leg[]; moves: number; travelMin: number; tight: number };

/**
 * The stops of one agenda day in start order and the moves between neighbours at different known venues.
 * The agenda never leaves less than the estimated travel time between two sessions, so a move counts as
 * tight against the official advice: under 30 minutes, or under the estimate plus 10 minutes.
 */
export function dayRoute(day: AgendaDay): DayRoute {
  const items = [...day.items].sort((a, b) => a.slot.start.localeCompare(b.slot.start));
  const stops: Stop[] = items.map((item, index) => ({
    order: index + 1, session: item.session, slot: item.slot, venue: venueById(item.slot.venue), pinned: item.pinned,
  }));

  const legs: Leg[] = [];
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1], to = stops[i];
    if (!from.venue || !to.venue || from.venue.id === to.venue.id) continue;
    const mode = travelMode(from.venue.id, to.venue.id);
    if (!mode) continue;
    const gapMin = toMinutes(to.slot.start) - toMinutes(from.slot.end);
    const needMin = travelMinutes(from.venue.id, to.venue.id);
    legs.push({ from, to, gapMin, needMin, tight: gapMin < Math.max(needMin + MARGIN_MIN, ADVISED_MIN), mode });
  }

  return {
    date: day.date, stops, legs, moves: legs.length,
    travelMin: legs.reduce((sum, leg) => sum + leg.needMin, 0),
    tight: legs.filter((leg) => leg.tight).length,
  };
}
