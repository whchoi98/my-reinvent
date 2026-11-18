import { describe, expect, it } from "vitest";

import { buildAgenda, fits } from "./agenda";
import { session, slot } from "./fixtures";
import { travelMinutes } from "./travel";

const ranked = (...sessions: ReturnType<typeof session>[]) => sessions.map((s, index) => ({ session: s, score: 10 - index, why: [] }));

describe("agenda", () => {
  it("knows how long it takes between venues", () => {
    expect(travelMinutes("venetian", "venetian")).toBe(0);
    expect(travelMinutes("venetian", "mgm-grand")).toBe(travelMinutes("mgm-grand", "venetian"));
    expect(travelMinutes("venetian", "mgm-grand")).toBeGreaterThanOrEqual(30);
    expect(travelMinutes(null, "venetian")).toBe(0);
    expect(travelMinutes("various-locations", "venetian")).toBe(0);
  });

  it("rejects overlaps and gaps too short for the walk", () => {
    const placed = [slot("2026-12-01", "10:00", "11:00", "venetian")];
    expect(fits(slot("2026-12-01", "10:30", "11:30", "venetian"), placed)).toBe(false);
    expect(fits(slot("2026-12-01", "11:00", "12:00", "venetian"), placed)).toBe(true);
    expect(fits(slot("2026-12-01", "11:00", "12:00", "mgm-grand"), placed)).toBe(false);
    expect(fits(slot("2026-12-01", "12:00", "13:00", "mgm-grand"), placed)).toBe(true);
    expect(fits(slot("2026-12-02", "10:00", "11:00", "mgm-grand"), placed)).toBe(true);
  });

  it("places pinned sessions first and picks a repeat that fits", () => {
    const keynote = session("KEY002", { times: [slot("2026-12-01", "08:30", "10:30")] });
    const repeat = session("AIM331", { times: [slot("2026-12-01", "10:00", "11:00"), slot("2026-12-02", "09:00", "10:00", "mgm-grand")] });
    const clash = session("CMP307", { times: [slot("2026-12-01", "09:00", "10:00")] });
    const agenda = buildAgenda([keynote, repeat, clash], { pins: new Set([keynote.key, repeat.key, clash.key]), ranked: [], fill: false });
    expect(agenda.days.map((day) => [day.date, day.items.map((item) => item.session.key)])).toEqual([
      ["2026-12-01", ["2026-KEY002"]], ["2026-12-02", ["2026-AIM331"]],
    ]);
    expect(agenda.conflicts).toEqual([clash]);
    expect(agenda.days[0].items[0].pinned).toBe(true);
  });

  it("fills free time by score, up to the daily limit, and reports the walk", () => {
    const pinned = session("P", { times: [slot("2026-12-01", "10:00", "11:00", "venetian")] });
    const best = session("R1", { times: [slot("2026-12-01", "12:00", "13:00", "mgm-grand")] });
    const overlapping = session("R2", { times: [slot("2026-12-01", "10:30", "11:30", "venetian")] });
    const third = session("R3", { times: [slot("2026-12-01", "15:00", "16:00", "mgm-grand")] });
    const options = { pins: new Set([pinned.key]), ranked: ranked(best, overlapping, third), fill: true };
    const day = buildAgenda([pinned, best, overlapping, third], options).days[0];
    expect(day.items.map((item) => [item.session.key, item.pinned, item.travelMin])).toEqual([
      ["2026-P", true, 0], ["2026-R1", false, travelMinutes("venetian", "mgm-grand")], ["2026-R3", false, 0],
    ]);
    expect(buildAgenda([pinned, best, third], { ...options, maxPerDay: 2 }).days[0].items).toHaveLength(2);
    expect(buildAgenda([pinned, best], { ...options, fill: false }).filled).toBe(0);
    const repeat = session("R4", { times: [slot("2026-12-02", "09:00", "10:00"), slot("2026-12-03", "09:00", "10:00")] });
    const twice = buildAgenda([repeat], { pins: new Set<string>(), ranked: ranked(repeat, repeat), fill: true });
    expect(twice.days.map((entry) => entry.date)).toEqual(["2026-12-02"]);
  });
});
