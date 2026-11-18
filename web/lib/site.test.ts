import { describe, expect, it } from "vitest";

import { LANGS, TEXT, YEARS, indexUrl, isLang } from "./site";

describe("site", () => {
  it("accepts only the two site languages", () => {
    expect(isLang("ko")).toBe(true);
    expect(isLang("en")).toBe(true);
    expect(isLang("ja")).toBe(false);
    expect(isLang("")).toBe(false);
  });

  it("builds the published index path", () => {
    expect(indexUrl(2026, "ko")).toBe("/data/2026/index.ko.json");
    expect(indexUrl(2025, "en")).toBe("/data/2025/index.en.json");
  });

  it("lists the newest year first and has text for every language", () => {
    expect([...YEARS]).toEqual([2026, 2025]);
    for (const lang of LANGS) {
      expect(TEXT[lang].title.length).toBeGreaterThan(0);
      expect(TEXT[lang].notice.length).toBeGreaterThan(0);
    }
  });
});
