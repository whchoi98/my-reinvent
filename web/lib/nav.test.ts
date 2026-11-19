import { describe, expect, it } from "vitest";

import { homeHref, langHref, newsHref, parsePath, sectionHref, sessionHref, yearHref } from "./nav";

describe("nav", () => {
  it("reads the language, year and section from a path", () => {
    expect(parsePath("/ko")).toEqual({ lang: "ko", year: 2026, section: "home", sessionKey: null });
    expect(parsePath("/en/2025")).toEqual({ lang: "en", year: 2025, section: "home", sessionKey: null });
    expect(parsePath("/ko/2026/sessions")).toEqual({ lang: "ko", year: 2026, section: "sessions", sessionKey: null });
    expect(parsePath("/ko/2025/sessions/2025-CMP307")).toEqual({ lang: "ko", year: 2025, section: "sessions", sessionKey: "2025-CMP307" });
    expect(parsePath("/en/2026/whats-new").section).toBe("whats-new");
    expect(parsePath("/ko/2026/map")).toEqual({ lang: "ko", year: 2026, section: "map", sessionKey: null });
    expect(parsePath("/").lang).toBe("ko");
  });

  it("builds links", () => {
    expect(homeHref("ko", 2026)).toBe("/ko");
    expect(homeHref("ko", 2025)).toBe("/ko/2025");
    expect(sectionHref("en", 2025, "agenda")).toBe("/en/2025/agenda");
    expect(sectionHref("en", 2026, "home")).toBe("/en");
    expect(sectionHref("ko", 2026, "map")).toBe("/ko/2026/map");
    expect(sessionHref("ko", 2025, "2025-CMP307")).toBe("/ko/2025/sessions/2025-CMP307");
  });

  it("keeps the screen when the language changes", () => {
    expect(langHref("/ko", "en")).toBe("/en");
    expect(langHref("/ko/2025/sessions/2025-CMP307", "en")).toBe("/en/2025/sessions/2025-CMP307");
    expect(langHref("/", "en")).toBe("/en");
  });

  it("keeps the section when the year changes and leaves a session detail for the list", () => {
    expect(yearHref("/ko", 2025)).toBe("/ko/2025");
    expect(yearHref("/ko/2025", 2026)).toBe("/ko");
    expect(yearHref("/en/2026/agenda", 2025)).toBe("/en/2025/agenda");
    expect(yearHref("/ko/2026/sessions/2026-ANT319", 2025)).toBe("/ko/2025/sessions");
  });

  it("builds the address of a What's New page", () => {
    expect(newsHref("ko", 2025, "launch-abc")).toBe("/ko/2025/whats-new/launch-abc");
  });

  it("sends an announcement id that does not match the pattern to the list", () => {
    for (const id of ["../x", "a/b", "a?b", "A", "", "a".repeat(161)]) expect(newsHref("en", 2026, id), id).toBe("/en/2026/whats-new");
    expect(newsHref("ko", 2025, "a".repeat(160))).toBe(`/ko/2025/whats-new/${"a".repeat(160)}`);
  });
});
