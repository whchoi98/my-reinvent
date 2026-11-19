import { describe, expect, it } from "vitest";

import {
  addDays, clock, formatUpdated, count, dateParts, dayList, eventPhase, eventToday, longDate, longMonthDay, monthDay, monthLabel, shortDate, toMinutes,
} from "./format";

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
    expect(longMonthDay("2026-11-29", "ko")).toBe("11월 29일");
    expect(longMonthDay("2026-11-29", "en")).toBe("Nov 29");
    expect(monthDay("2026-12-04")).toBe("12.04");
  });

  it("counts and converts clock times", () => {
    expect(count(1975)).toBe("1,975");
    expect(toMinutes("16:30")).toBe(990);
  });

  it("reads today at the event's UTC offset, not the visitor's", () => {
    expect(eventToday(-480, new Date("2026-11-30T07:59:00Z"))).toBe("2026-11-29");
    expect(eventToday(-480, new Date("2026-11-30T08:00:00Z"))).toBe("2026-11-30");
    expect(eventToday(540, new Date("2026-11-29T15:00:00Z"))).toBe("2026-11-30");
  });

  it("steps through calendar days across month ends", () => {
    expect(addDays("2026-11-30", -1)).toBe("2026-11-29");
    expect(addDays("2026-11-30", 2)).toBe("2026-12-02");
    expect(dayList("2026-11-30", "2026-12-02")).toEqual(["2026-11-30", "2026-12-01", "2026-12-02"]);
    expect(dayList("2026-12-02", "2026-11-30")).toEqual([]);
  });

  it("places today against the event week", () => {
    const event = { start: "2026-11-30", end: "2026-12-04" };
    expect(eventPhase("2026-11-18", event)).toEqual({ phase: "before", days: 12 });
    expect(eventPhase("2026-11-30", event)).toEqual({ phase: "during", day: 1 });
    expect(eventPhase("2026-12-04", event)).toEqual({ phase: "during", day: 5 });
    expect(eventPhase("2026-12-05", event)).toEqual({ phase: "after" });
  });

  it("labels a month chip", () => {
    expect(monthLabel("2025-12", "ko")).toBe("12월");
    expect(monthLabel("2025-12", "en")).toBe("Dec");
    expect(monthLabel("2026-01", "en")).toBe("Jan");
  });

  it("writes when the data was refreshed in the given time zone", () => {
    const iso = "2026-11-19T00:05:41+00:00";
    expect(formatUpdated(iso, "ko", "Asia/Seoul")).toBe("11월 19일 09:05");
    expect(formatUpdated(iso, "en", "Asia/Seoul")).toBe("Nov 19, 09:05");
    expect(formatUpdated(iso, "en", "America/Los_Angeles")).toBe("Nov 18, 16:05");
    expect(formatUpdated("2026-11-19T15:00:00Z", "ko", "Asia/Seoul")).toBe("11월 20일 00:00");
    expect(formatUpdated("2026-03-02T01:07:00Z", "en", "UTC")).toBe("Mar 2, 01:07");
  });

  it("gives nothing for a date that does not parse", () => {
    expect(formatUpdated("", "ko", "UTC")).toBeNull();
    expect(formatUpdated("not a date", "en", "UTC")).toBeNull();
  });

  it("gives nothing for text that a Date would read but that is not a full timestamp", () => {
    for (const text of ["42", "2026", "2026-11-19", "2026-11-19T10:00", "2026-11-19 10:00:00Z", " 2026-11-19T10:00Z"]) {
      expect(formatUpdated(text, "ko", "UTC"), text).toBeNull();
    }
  });

  it("takes every full timestamp shape: seconds and fractions optional, Z or an offset with or without a colon", () => {
    expect(formatUpdated("2026-11-19T10:00Z", "en", "UTC")).toBe("Nov 19, 10:00");
    expect(formatUpdated("2026-11-19T10:00:00.123+09:00", "en", "UTC")).toBe("Nov 19, 01:00");
    expect(formatUpdated("2026-11-19T10:00:00+0900", "en", "UTC")).toBe("Nov 19, 01:00");
  });
});
