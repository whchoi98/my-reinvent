import { describe, expect, it } from "vitest";

import type { AgendaDay, AgendaItem } from "./agenda";
import { dayRoute } from "./route";
import type { IndexSession, Slot } from "./types";

function item(key: string, venue: string | null, start: string, end: string): AgendaItem {
  const slot: Slot = { date: "2026-12-01", start, end, venue, room: null };
  const session = { key, title: key, times: [slot] } as unknown as IndexSession;
  return { session, slot, pinned: true, travelMin: 0 };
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

  it("does not mark a leg tight when the gap equals the travel time", () => {
    const route = dayRoute(day(item("a", "venetian", "09:00", "10:00"), item("b", "caesars-forum", "10:15", "11:00")));
    expect(route.legs[0].tight).toBe(false);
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

  it("handles an empty day", () => {
    expect(dayRoute(day())).toEqual({ date: "2026-12-01", stops: [], legs: [], moves: 0, travelMin: 0, tight: 0 });
  });
});
