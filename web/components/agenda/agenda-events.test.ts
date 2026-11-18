import { describe, expect, it } from "vitest";

import { buildAgenda } from "@/lib/agenda";
import { session, slot } from "@/lib/fixtures";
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
      { uid: "2026-KEY002-2026-12-01-0830", date: "2026-12-01", start: "08:30", end: "09:30", summary: "CEO Keynote",
        location: "", description: "About x", url: "https://example.com/ko/2026/sessions/2026-KEY002" },
      { uid: "2026-AIM331-2026-12-01-1000", date: "2026-12-01", start: "10:00", end: "11:00", summary: "[AIM331] Title AIM331",
        location: "Venetian | Level 2 | Titian 2204", description: "소개", url: "https://example.com/ko/2026/sessions/2026-AIM331" },
    ]);
  });
});
