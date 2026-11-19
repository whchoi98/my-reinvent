import { describe, expect, it } from "vitest";

import type { AgendaDay, AgendaItem } from "./agenda";
import { ADVISED_MIN, MARGIN_MIN, dayRoute } from "./route";
import type { IndexSession, Slot } from "./types";

function item(key: string, venue: string | null, start: string, end: string, pinned = true): AgendaItem {
  const slot: Slot = { date: "2026-12-01", start, end, venue, room: null };
  const session = { key, title: key, times: [slot] } as unknown as IndexSession;
  return { session, slot, pinned, travelMin: 0 };
}
const day = (...items: AgendaItem[]): AgendaDay => ({ date: "2026-12-01", items });

describe("dayRoute", () => {
  it("makes one leg for three stops where only the last changes venue", () => {
    const route = dayRoute(day(
      item("a", "venetian", "09:00", "10:00"),
      item("b", "venetian", "10:30", "11:30"),
      item("c", "mgm-grand", "13:00", "14:00"),
    ));
    expect(route.date).toBe("2026-12-01");
    expect(route.stops.map((s) => s.order)).toEqual([1, 2, 3]);
    expect(route.stops[0].venue?.id).toBe("venetian");
    expect(route.legs).toHaveLength(1);
    const leg = route.legs[0];
    expect(leg.from.session.key).toBe("b");
    expect(leg.to.session.key).toBe("c");
    expect(leg).toMatchObject({ gapMin: 90, needMin: 35, tight: false, mode: "monorail-walk-or-shuttle" });
    expect(route).toMatchObject({ moves: 1, travelMin: 35, tight: 0 });
  });

  it("marks a leg tight when the gap is shorter than the travel time", () => {
    const route = dayRoute(day(item("a", "venetian", "09:00", "10:00"), item("b", "mgm-grand", "10:20", "11:00")));
    expect(route.legs[0]).toMatchObject({ gapMin: 20, needMin: 35, tight: true });
    expect(route.tight).toBe(1);
  });

  it("gives a negative gap, and a tight leg, when the next session starts before the last one ends", () => {
    const route = dayRoute(day(item("a", "venetian", "09:00", "10:30"), item("b", "mgm-grand", "10:00", "11:00")));
    expect(route.stops.map((s) => s.session.key)).toEqual(["a", "b"]);
    expect(route.legs[0]).toMatchObject({ gapMin: -30, needMin: 35, tight: true });
    expect(route).toMatchObject({ moves: 1, travelMin: 35, tight: 1 });
  });

  it("orders the stops by start time whatever order they come in", () => {
    const route = dayRoute(day(item("late", "mgm-grand", "15:00", "16:00"), item("early", "venetian", "09:00", "10:00")));
    expect(route.stops.map((s) => s.session.key)).toEqual(["early", "late"]);
    expect(route.stops.map((s) => s.order)).toEqual([1, 2]);
  });

  it("marks a leg tight when the gap only equals the travel time", () => {
    const route = dayRoute(day(item("a", "venetian", "09:00", "10:00"), item("b", "caesars-forum", "10:15", "11:00")));
    expect(route.legs[0]).toMatchObject({ gapMin: 15, needMin: 15, tight: true });
  });

  it("marks a leg tight under the official 30 minutes or under the estimate plus 10 minutes", () => {
    expect([ADVISED_MIN, MARGIN_MIN]).toEqual([30, 10]);
    const leg = (from: string, to: string, start: string) => dayRoute(day(item("a", from, "09:00", "10:00"), item("b", to, start, "12:00"))).legs[0];
    // [from, to, next start, gap, travel, tight]
    const cases: [string, string, string, number, number, boolean][] = [
      ["mgm-grand", "caesars-forum", "10:30", 30, 30, true], // as long as the trip
      ["mgm-grand", "caesars-forum", "10:39", 39, 30, true],
      ["mgm-grand", "caesars-forum", "10:40", 40, 30, false], // the trip and 10 minutes
      ["venetian", "caesars-forum", "10:25", 25, 15, true], // more than the walk, under the advice
      ["venetian", "caesars-forum", "10:30", 30, 15, false], // the low end of the advice
      ["mgm-grand", "wynn-encore", "11:00", 60, 40, false],
      ["venetian", "mgm-grand", "10:44", 44, 35, true],
      ["venetian", "mgm-grand", "10:45", 45, 35, false],
    ];
    for (const [from, to, start, gapMin, needMin, tight] of cases) {
      expect(leg(from, to, start), `${from} to ${to} at ${start}`).toMatchObject({ gapMin, needMin, tight });
    }
  });

  it("makes no leg next to a session without a known venue", () => {
    const route = dayRoute(day(
      item("a", "venetian", "09:00", "10:00"),
      item("b", "various-locations", "10:30", "11:00"),
      item("c", null, "11:30", "12:00"),
      item("d", "mgm-grand", "12:30", "13:00"),
    ));
    expect(route.stops.map((s) => s.venue?.id ?? null)).toEqual(["venetian", null, null, "mgm-grand"]);
    expect(route.legs).toHaveLength(0);
    expect(route).toMatchObject({ moves: 0, travelMin: 0, tight: 0 });
  });

  it("orders the stops by start time and sums the legs", () => {
    const route = dayRoute(day(
      item("c", "caesars-palace", "15:00", "16:00"),
      item("a", "venetian", "09:00", "10:00"),
      item("b", "caesars-forum", "11:00", "12:00"),
    ));
    expect(route.stops.map((s) => s.session.key)).toEqual(["a", "b", "c"]);
    expect(route.legs.map((l) => l.needMin)).toEqual([15, 15]);
    expect(route).toMatchObject({ moves: 2, travelMin: 30 });
  });

  it("keeps whether each stop was saved or recommended, as the agenda placed it", () => {
    const route = dayRoute(day(
      item("rec", "mgm-grand", "13:00", "14:00", false),
      item("mine", "venetian", "09:00", "10:00"),
    ));
    expect(route.stops.map((s) => [s.session.key, s.pinned])).toEqual([["mine", true], ["rec", false]]);
  });

  it("handles an empty day", () => {
    expect(dayRoute(day())).toEqual({ date: "2026-12-01", stops: [], legs: [], moves: 0, travelMin: 0, tight: 0 });
  });
});
