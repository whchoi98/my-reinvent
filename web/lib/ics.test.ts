import { describe, expect, it } from "vitest";

import { escapeText, fold, toIcs, utcStamp } from "./ics";

describe("ics", () => {
  it("turns venue time into UTC", () => {
    expect(utcStamp("2026-11-30", "16:00", -480)).toBe("20261201T000000Z");
    expect(utcStamp("2026-12-01", "08:30", -480)).toBe("20261201T163000Z");
  });

  it("escapes text and folds long lines by bytes", () => {
    expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
    expect(escapeText("a\rb\r\nc")).toBe("a\\nb\\nc");
    const lines = fold("SUMMARY:" + "가".repeat(60));
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(lines.slice(1).every((line) => line.startsWith(" "))).toBe(true);
    expect(lines.map((line, index) => (index ? line.slice(1) : line)).join("")).toBe("SUMMARY:" + "가".repeat(60));
  });

  it("writes one event per item", () => {
    const calendar = toIcs([{ uid: "2026-AIM331-2026-12-01-1000", date: "2026-12-01", start: "10:00", end: "11:00",
      summary: "[AIM331] Build agents, fast", location: "Venetian, Level 2", description: "소개", url: "https://example.com/ko/2026/sessions/2026-AIM331" }],
      { utcOffsetMinutes: -480, now: new Date(Date.UTC(2026, 10, 18, 9, 0, 0)), name: "re:Invent 2026" });
    expect(calendar.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(calendar.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(calendar).toContain("UID:2026-AIM331-2026-12-01-1000@my-reinvent\r\n");
    expect(calendar).toContain("DTSTAMP:20261118T090000Z\r\n");
    expect(calendar).toContain("DTSTART:20261201T180000Z\r\nDTEND:20261201T190000Z\r\n");
    expect(calendar).toContain("SUMMARY:[AIM331] Build agents\\, fast\r\n");
    expect(calendar).toContain("X-WR-CALNAME:re:Invent 2026\r\n");
  });
});
