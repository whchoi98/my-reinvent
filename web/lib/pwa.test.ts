import { readFileSync } from "node:fs";
import vm from "node:vm";

import { describe, expect, it } from "vitest";

import manifest from "@/app/manifest";

import { warmMonthUrls, warmUrls } from "./pwa";

const ORIGIN = "https://site.test";

/**
 * The worker's own `warmable`, run from the file the browser loads, so the rule and the list cannot drift
 * apart. The worker only registers listeners when it starts; nothing else of it runs here.
 */
function workerRule(): (path: unknown) => string | null {
  const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  const context = vm.createContext({ URL, self: { location: { origin: ORIGIN }, addEventListener: () => {} } });
  vm.runInContext(source, context);
  return context.warmable;
}

describe("warmMonthUrls", () => {
  const months = (...ids: unknown[]) => ids.map((id) => ({ id, count: 1 }));

  it("names the month files of the three newest months, which the default list reads", () => {
    expect(warmMonthUrls({ year: 2026, months: months("2026-12", "2026-11", "2026-10", "2026-09") })).toEqual([
      "/data/whatsnew/2026/months/2026-12.json",
      "/data/whatsnew/2026/months/2026-11.json",
      "/data/whatsnew/2026/months/2026-10.json",
    ]);
  });

  it("names fewer when the index has fewer months", () => {
    expect(warmMonthUrls({ year: 2025, months: months("2025-12") })).toEqual(["/data/whatsnew/2025/months/2025-12.json"]);
    expect(warmMonthUrls({ year: 2025, months: [] })).toEqual([]);
  });

  it("names none for an index without a months array or without a known year", () => {
    for (const index of [null, "x", [], {}, { year: 2026 }, { year: 2026, months: "2026-11" }, { year: 2027, months: months("2027-01") },
      { year: "2026", months: months("2026-11") }]) {
      expect(warmMonthUrls(index)).toEqual([]);
    }
  });

  it("leaves out an id that is not YYYY-MM", () => {
    expect(warmMonthUrls({ year: 2026, months: [...months("2026-11", "../../x", 202610), null] })).toEqual([
      "/data/whatsnew/2026/months/2026-11.json",
    ]);
    expect(warmMonthUrls({ year: 2026, months: months("2026-13", "2026-1", "2026-11?x", "2026-10") })).toEqual([]);
  });
});

describe("warmUrls", () => {
  it("lists the main screens and the list data of the language", () => {
    const urls = warmUrls("ko");
    expect(urls).toContain("/ko");
    expect(urls).toContain("/ko/2026/sessions");
    expect(urls).toContain("/data/2026/index.ko.json");
    expect(urls).toContain("/data/whatsnew/2025/index.json");
  });

  it("uses the language of the page for the data files", () => {
    const urls = warmUrls("en");
    expect(urls).toContain("/data/2025/labels.en.json");
    expect(urls.some((url) => url.includes(".ko."))).toBe(false);
  });

  it("warms the venue map, which exists for 2026 only, and the worker keeps it", () => {
    const warmable = workerRule();
    for (const lang of ["ko", "en"] as const) {
      expect(warmUrls(lang)).toContain(`/${lang}/2026/map`);
      expect(warmUrls(lang)).not.toContain(`/${lang}/2025/map`);
      expect(warmable(`/${lang}/2026/map`)).toBe(`/${lang}/2026/map`);
      // A stored copy is looked up by its full address when the cache is trimmed: a warmed page is not trimmed first.
      expect(warmable(`${ORIGIN}/${lang}/2026/map`)).toBe(`/${lang}/2026/map`);
    }
  });

  it("stays within the 40 addresses the worker takes from one message", () => {
    for (const lang of ["ko", "en"] as const) expect(warmUrls(lang).length).toBeLessThanOrEqual(40);
  });

  it("holds same-origin paths only, without duplicates", () => {
    const urls = warmUrls("ko");
    for (const url of urls) {
      expect(url.startsWith("/")).toBe(true);
      expect(url.startsWith("//")).toBe(false);
    }
    expect(new Set(urls).size).toBe(urls.length);
  });
});

describe("the worker's rule for addresses stored ahead of time", () => {
  const warmable = workerRule();

  it("accepts every page that warmUrls names, in both languages", () => {
    for (const lang of ["ko", "en"] as const) {
      const pages = warmUrls(lang).filter((url) => !url.startsWith("/data/"));
      expect(pages.length).toBeGreaterThan(0);
      for (const url of pages) expect(warmable(url), url).toBe(url);
    }
  });

  it("accepts every data file that warmUrls and warmMonthUrls name, in both languages", () => {
    const months = warmMonthUrls({ year: 2026, months: [{ id: "2026-12" }, { id: "2026-11" }, { id: "2026-10" }] });
    for (const lang of ["ko", "en"] as const) {
      const data = [...warmUrls(lang).filter((url) => url.startsWith("/data/")), ...months];
      expect(data.length).toBeGreaterThan(months.length);
      for (const url of data) expect(warmable(url), url).toBe(url);
    }
  });

  it("still refuses other pages, other origins, queries and paths that climb out", () => {
    for (const url of ["/ko/2026/other", "/ja/2026/map", "/ko/2026/map?day=2026-12-01", "https://elsewhere.test/ko", "/data/../x.json", 7]) {
      expect(warmable(url), String(url)).toBeNull();
    }
  });
});

describe("manifest", () => {
  const m = manifest();

  it("starts on the Korean home as a standalone app", () => {
    expect(m.start_url).toBe("/ko");
    expect(m.display).toBe("standalone");
  });

  it("has three icons and exactly one maskable", () => {
    expect(m.icons).toHaveLength(3);
    expect(m.icons?.filter((icon) => icon.purpose === "maskable")).toHaveLength(1);
  });
});
