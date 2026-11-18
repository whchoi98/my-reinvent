import { describe, expect, it } from "vitest";

import { clock, count, dateParts, eventPhase, longDate, monthDay, shortDate, toMinutes, todayIso } from "./format";

describe("format", () => {
  it("writes durations", () => {
    expect(clock(0)).toBe("00:00");
    expect(clock(585)).toBe("09:45");
    expect(clock(3725)).toBe("1:02:05");
  });

  it("writes dates in both languages", () => {
    expect(dateParts("2026-11-30")).toEqual({ y: 2026, m: 11, d: 30, wd: 1 });
    expect(shortDate("2026-11-30", "ko")).toBe("11.30 (월)");
    expect(shortDate("2026-12-01", "en")).toBe("TUE DEC 1");
    expect(longDate("2025-12-03", "ko")).toBe("2025년 12월 3일");
    expect(longDate("2025-12-03", "en")).toBe("Dec 3, 2025");
    expect(monthDay("2026-12-04")).toBe("12.04");
  });

  it("counts and converts clock times", () => {
    expect(count(1975)).toBe("1,975");
    expect(toMinutes("16:30")).toBe(990);
    expect(todayIso(new Date(2026, 10, 18, 9))).toBe("2026-11-18");
  });

  it("places today against the event week", () => {
    const event = { start: "2026-11-30", end: "2026-12-04" };
    expect(eventPhase("2026-11-18", event)).toEqual({ phase: "before", days: 12 });
    expect(eventPhase("2026-11-30", event)).toEqual({ phase: "during", day: 1 });
    expect(eventPhase("2026-12-04", event)).toEqual({ phase: "during", day: 5 });
    expect(eventPhase("2026-12-05", event)).toEqual({ phase: "after" });
  });
});
