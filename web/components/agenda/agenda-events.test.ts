import { describe, expect, it } from "vitest";

import { buildAgenda } from "@/lib/agenda";
import { session, slot } from "@/lib/fixtures";
import { toIcs } from "@/lib/ics";
import { makeLabels } from "@/lib/labels";

import { agendaEvents } from "./agenda-events";

const label = makeLabels({ topic: [], service: [], role: [], industry: [], interest: [], type: [],
  venue: [{ id: "venetian", label: "Venetian" }], level: [], day: [] });

describe("agendaEvents", () => {
  it("makes one calendar event per agenda item", () => {
    const first = session("AIM331", { oneLine: "소개", times: [{ ...slot("2026-12-01", "10:00", "11:00"), room: "Venetian | Level 2 | Titian 2204" }] });
    const coded = session("x", { key: "2026-KEY002", code: null, title: "CEO Keynote", times: [slot("2026-12-01", "08:30", "09:30", null)] });
    const agenda = buildAgenda([first, coded], { pins: new Set([first.key, coded.key]), ranked: [], fill: false });
    expect(agendaEvents(agenda, { lang: "ko", year: 2026, origin: "https://example.com", label })).toEqual([
      { uid: "2026-KEY002", date: "2026-12-01", start: "08:30", end: "09:30", summary: "CEO Keynote",
        location: "", description: "About x", url: "https://example.com/ko/2026/sessions/2026-KEY002" },
      { uid: "2026-AIM331", date: "2026-12-01", start: "10:00", end: "11:00", summary: "[AIM331] Title AIM331",
        location: "Venetian | Level 2 | Titian 2204", description: "소개", url: "https://example.com/ko/2026/sessions/2026-AIM331" },
    ]);
  });

  it("keeps one UID per session, so a plan that moved it to another repeat moves the calendar event", () => {
    const repeated = session("AIM331", { times: [slot("2026-12-01", "10:00", "11:00"), slot("2026-12-03", "14:00", "15:00")] });
    const clash = session("SEC322", { times: [slot("2026-12-01", "10:00", "11:00")] });
    const options = { lang: "ko" as const, year: 2026 as const, origin: "https://example.com", label };
    const alone = agendaEvents(buildAgenda([repeated], { pins: new Set([repeated.key]), ranked: [], fill: false }), options);
    const moved = agendaEvents(buildAgenda([repeated, clash], { pins: new Set([repeated.key, clash.key]), ranked: [], fill: false }), options);
    const first = alone.find((event) => event.uid === "2026-AIM331")!;
    const second = moved.find((event) => event.uid === "2026-AIM331")!;
    expect(first.date).toBe("2026-12-01");
    expect(second.date).toBe("2026-12-03");
    expect(toIcs([second], { utcOffsetMinutes: -480, now: new Date(Date.UTC(2026, 10, 18)), name: "x" })).toContain("UID:2026-AIM331@my-reinvent\r\n");
  });
});
