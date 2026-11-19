import { describe, expect, it } from "vitest";

import manifest from "@/app/manifest";

import { warmMonthUrls, warmUrls } from "./pwa";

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

  it("warms the venue map, which exists for 2026 only", () => {
    expect(warmUrls("ko")).toContain("/ko/2026/map");
    expect(warmUrls("en")).toContain("/en/2026/map");
    expect(warmUrls("ko")).not.toContain("/ko/2025/map");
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
