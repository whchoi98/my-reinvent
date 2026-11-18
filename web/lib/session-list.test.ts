import { describe, expect, it } from "vitest";

import { emptyFilters } from "./filters";
import { makeLabels } from "./labels";
import {
  activeChips, chosenDay, clearFilters, currentSort, facetName, listOptions, offeredOnly, prefsHref, sortChoices, sortName,
} from "./session-list";
import { text } from "./text";

const label = makeLabels({
  topic: [{ id: "compute", label: "컴퓨팅" }], service: [], role: [], industry: [], interest: [], type: [], venue: [],
  level: [{ id: 300, label: "300 – 고급" }], day: [{ id: "2026-12-01", label: "12월 1일 (화)" }],
});

describe("session list", () => {
  it("offers time first in a year with a schedule and code first in a year of videos", () => {
    expect(sortChoices(2026)).toEqual(["time", "code", "match"]);
    expect(sortChoices(2025)).toEqual(["code", "length", "match"]);
    expect(sortChoices(2025).map((sort) => sortName(text("ko"), sort))).toEqual(["코드순", "긴 영상순", "추천순"]);
  });

  it("falls back to the year's first sort when the address asks for one the year does not offer", () => {
    expect(currentSort(2026, null)).toBe("time");
    expect(currentSort(2026, "match")).toBe("match");
    expect(currentSort(2026, "length")).toBe("time");
    expect(currentSort(2025, "time")).toBe("code");
    expect(currentSort(2025, "length")).toBe("length");
  });

  it("follows the day only when exactly one is chosen", () => {
    const filters = emptyFilters();
    expect(chosenDay(filters)).toBeUndefined();
    filters.facets.day = ["2026-12-01"];
    expect(chosenDay(filters)).toBe("2026-12-01");
    filters.facets.day = ["2026-12-01", "2026-12-02"];
    expect(chosenDay(filters)).toBeUndefined();
  });

  it("names a chip for each flag and value, in panel order, and each chip leaves the others in place", () => {
    const filters = { ...emptyFilters(), q: "agent", newOnly: true, pinnedOnly: true, sort: "code" as const };
    filters.facets.level = ["300"];
    filters.facets.day = ["2026-12-01"];
    filters.facets.topic = ["compute", "unknown-topic"];
    const chips = activeChips(filters, label, text("ko"));
    expect(chips.map((chip) => chip.name)).toEqual(["신규 출시만", "담은 세션만", "12월 1일 (화)", "컴퓨팅", "unknown-topic", "300 – 고급"]);
    expect(new Set(chips.map((chip) => chip.id)).size).toBe(chips.length);
    const topic = chips.find((chip) => chip.name === "컴퓨팅")!;
    expect(topic.without.facets.topic).toEqual(["unknown-topic"]);
    expect(topic.without.facets.level).toEqual(["300"]);
    expect(topic.without.q).toBe("agent");
    expect(chips[0].without.newOnly).toBe(false);
    expect(chips[0].without.pinnedOnly).toBe(true);
    expect(activeChips(emptyFilters(), label, text("en"))).toEqual([]);
  });

  it("clears every filter but keeps the words, the sort and the view", () => {
    const filters = { ...emptyFilters(), q: "agent", newOnly: true, sort: "code" as const, view: "table" as const };
    filters.facets.service = ["amazon-s3"];
    const cleared = clearFilters(filters);
    expect(cleared).toEqual({ ...emptyFilters(), q: "agent", sort: "code", view: "table" });
  });

  it("keeps a short facet in data order and puts a long one in count order, found by name", () => {
    const counts = new Map([["b", 5], ["c", 9]]);
    const short = [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }, { id: "c", label: "Gamma" }];
    expect(listOptions(short, counts, "zzz").map((option) => [option.id, option.count])).toEqual([["a", 0], ["b", 5], ["c", 9]]);

    const long = Array.from({ length: 13 }, (_, i) => ({ id: `s${i}`, label: i === 7 ? "Amazon S3" : `Service ${i}` }));
    const many = new Map([["s3", 2], ["s7", 8], ["s12", 2]]);
    const listed = listOptions(long, many, "");
    expect(listed.slice(0, 3).map((option) => option.id)).toEqual(["s7", "s3", "s12"]);
    expect(listed).toHaveLength(13);
    expect(listOptions(long, many, "  amazon s3 ").map((option) => option.id)).toEqual(["s7"]);
    expect(listOptions(long, many, "SERVICE 1").map((option) => option.id)).toEqual(["s12", "s1", "s10", "s11"]);
  });

  it("compares level values as text", () => {
    const levels = [{ id: 300, label: "300 – Advanced" }, { id: 500, label: "500 – Distinguished" }];
    expect(listOptions(levels, new Map([["500", 38]]), "")).toEqual([
      { id: "300", label: "300 – Advanced", count: 0 },
      { id: "500", label: "500 – Distinguished", count: 38 },
    ]);
  });

  it("names every facet in both languages", () => {
    expect(facetName(text("ko"), "interest")).toBe("관심 분야");
    expect(facetName(text("en"), "venue")).toBe("Venue");
  });

  it("drops facet values the index does not offer and keeps everything else", () => {
    const facets = {
      topic: [{ id: "compute", label: "컴퓨팅" }], service: [], role: [], industry: [], interest: [], type: [], venue: [],
      level: [{ id: 300, label: "300 – 고급" }], day: [],
    };
    const filters = { ...emptyFilters(), q: "any sentence", newOnly: true, sort: "code" as const, view: "table" as const };
    filters.facets.topic = ["any sentence", "compute"];
    filters.facets.level = ["300", "999"];
    filters.facets.day = ["2026-12-01"];
    const kept = offeredOnly(filters, facets);
    expect(kept.facets.topic).toEqual(["compute"]);
    expect(kept.facets.level).toEqual(["300"]);
    expect(kept.facets.day).toEqual([]);
    expect(kept).toEqual({ ...filters, facets: { ...filters.facets, topic: ["compute"], level: ["300"], day: [] } });
    // Nothing to drop: the same object, so a caller can tell nothing changed.
    expect(offeredOnly(kept, facets)).toBe(kept);
  });

  it("sends preferences to the picks on the home of a year that has them", () => {
    expect(prefsHref("ko", 2026)).toBe("/ko#pick");
    expect(prefsHref("en", 2025)).toBe("/en#pick");
  });
});
