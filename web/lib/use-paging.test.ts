import { describe, expect, it } from "vitest";

import { MAX_REMEMBERED_ROWS, parseRows } from "./use-paging";

describe("parseRows", () => {
  it("brings back a remembered number above one page, at most the cap", () => {
    expect(parseRows("180", 60)).toBe(180);
    expect(parseRows("9999", 60)).toBe(MAX_REMEMBERED_ROWS);
    expect(MAX_REMEMBERED_ROWS).toBe(600);
  });

  it("starts at one page for anything else", () => {
    for (const raw of [null, "", "abc", "30", "60", "120.5", "-200", "1e9x"]) expect(parseRows(raw, 60), String(raw)).toBe(60);
  });
});
