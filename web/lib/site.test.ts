import { describe, expect, it } from "vitest";

import { KEY_PATTERN, YEARS, indexUrl, isLang, labelsUrl, sessionUrl, newsIndexUrl, newsItemUrl, newsMonthUrl, NEWS_ID, statusUrl, toYear } from "./site";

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

  it("builds the published label file path", () => {
    expect(labelsUrl(2026, "ko")).toBe("/data/2026/labels.ko.json");
    expect(labelsUrl(2025, "en")).toBe("/data/2025/labels.en.json");
  });

  it("lists the newest year first", () => {
    expect([...YEARS]).toEqual([2026, 2025]);
  });

  it("parses years and builds data paths", () => {
    expect(toYear("2026")).toBe(2026);
    expect(toYear("2027")).toBeNull();
    expect(toYear("")).toBeNull();
    expect(sessionUrl(2025, "2025-CMP307")).toBe("/data/2025/sessions/2025-CMP307.json");
    expect(newsIndexUrl(2026)).toBe("/data/whatsnew/2026/index.json");
    expect(newsMonthUrl(2025, "2025-11")).toBe("/data/whatsnew/2025/months/2025-11.json");
    expect(newsItemUrl(2025, "launch-abc-1")).toBe("/data/whatsnew/2025/items/launch-abc-1.json");
    expect(NEWS_ID.test("launch-8wozd2h5egjsqvsvn9vomx")).toBe(true);
    expect(NEWS_ID.test("../x")).toBe(false);
    expect(NEWS_ID.test("A")).toBe(false);
    expect(NEWS_ID.test("a".repeat(161))).toBe(false);
    expect(KEY_PATTERN.test("2025-yt-Sh0Ro00_rpA")).toBe(true);
    expect(KEY_PATTERN.test("../etc")).toBe(false);
  });

  it("builds the path of the refresh status file", () => {
    expect(statusUrl()).toBe("/data/status.json");
  });
});
