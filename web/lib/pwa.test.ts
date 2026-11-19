import { describe, expect, it } from "vitest";

import manifest from "@/app/manifest";

import { warmUrls } from "./pwa";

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
