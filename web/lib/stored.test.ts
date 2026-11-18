import { describe, expect, it } from "vitest";

import { EMPTY_PREFS } from "./recommend";
import { parsePins, parsePrefs } from "./stored";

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
});
