import { describe, expect, it } from "vitest";

import { EMPTY_PREFS } from "./recommend";
import { MAX_PINS, parsePins, parsePrefs } from "./stored";

describe("stored", () => {
  it("reads preferences and ignores broken values", () => {
    expect(parsePrefs(null)).toEqual(EMPTY_PREFS);
    expect(parsePrefs("{oops")).toEqual(EMPTY_PREFS);
    expect(parsePrefs(JSON.stringify({ position: "manager", role: "data-engineer", interests: ["a", 3], extra: 1 })))
      .toEqual({ ...EMPTY_PREFS, position: "manager", role: "data-engineer", interests: ["a"] });
    expect(parsePrefs(JSON.stringify({ position: "king" })).position).toBe("");
  });

  it("reads pinned keys", () => {
    expect(parsePins(null)).toEqual([]);
    expect(parsePins("[1,\"2026-AIM331\",\"../x\",\"2026-AIM331\"]")).toEqual(["2026-AIM331"]);
    expect(parsePins("{}")).toEqual([]);
  });

  it("keeps every valid pin, whatever sits before it, up to the cap", () => {
    const many = Array.from({ length: 120 }, (_, index) => `2026-AIM${index}`);
    expect(parsePins(JSON.stringify(many))).toEqual(many);
    const junk = Array.from({ length: 100 }, () => "not a key");
    expect(parsePins(JSON.stringify([...junk, "2026-AIM331"]))).toEqual(["2026-AIM331"]);
    const flood = Array.from({ length: MAX_PINS + 50 }, (_, index) => `2026-X${index}`);
    expect(parsePins(JSON.stringify(flood))).toHaveLength(MAX_PINS);
  });

  it("returns a fresh default each time and drops duplicate or oversized tags", () => {
    const first = parsePrefs(null);
    first.topics.push("compute");
    expect(parsePrefs(null).topics).toEqual([]);
    expect(parsePrefs(JSON.stringify({ topics: ["a", "a", "x".repeat(200)] })).topics).toEqual(["a"]);
  });
});
