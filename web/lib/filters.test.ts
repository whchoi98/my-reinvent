import { describe, expect, it } from "vitest";

import { applyFilters, emptyFilters, facetCounts, parseFilters, QUERY_BUDGET, sortSessions, toSearch, toggleFacet } from "./filters";
import { session, slot } from "./fixtures";
import { makeLabels } from "./labels";

const A = session("AIM331", { title: "Build agents with AgentCore", topics: ["artificial-intelligence"], level: 300,
  services: ["amazon-bedrock-agentcore"], times: [slot("2026-12-01", "10:00", "11:00"), slot("2026-12-02", "09:00", "10:00", "mgm-grand")] });
const B = session("CMP307", { title: "Graviton deep dive", topics: ["compute"], level: 400, type: "chalk-talk",
  speakers: ["Ada Lovelace"], newLaunch: true, times: [slot("2026-11-30", "16:00", "17:00", "mgm-grand")] });
const C = session("KEY002", { title: "CEO Keynote", type: "keynote", level: null, code: null });
const ALL = [A, B, C];
const NONE = new Set<string>();

describe("filters", () => {
  it("round-trips through the query string", () => {
    const filters = { ...emptyFilters(), q: "agent core", newOnly: true, sort: "code" as const, view: "table" as const };
    filters.facets.topic = ["compute", "artificial-intelligence"];
    filters.facets.level = ["300"];
    const search = toSearch(filters);
    expect(search).toBe("?q=agent%20core&topic=compute,artificial-intelligence&level=300&new=1&sort=code&view=table");
    expect(parseFilters(search)).toEqual(filters);
    expect(toSearch(emptyFilters())).toBe("");
    expect(parseFilters("?sort=nonsense&view=x&topic=").sort).toBeNull();
  });

  it("drops duplicate values inside one facet", () => {
    expect(parseFilters("?topic=a,a,b,a").facets.topic).toEqual(["a", "b"]);
    expect(parseFilters("?topic=a,a").facets.topic).toEqual(["a"]);
  });

  it("does not throw on a lone surrogate in the words", () => {
    expect(toSearch({ ...emptyFilters(), q: "ab\uD83D" })).toBe("?q=ab");
  });

  it("keeps the query string under the budget", () => {
    const filters = emptyFilters();
    filters.facets.service = Array.from({ length: 200 }, (_, index) => `amazon-service-with-a-long-name-${index}`);
    filters.sort = "code";
    const search = toSearch(filters);
    expect(search.length).toBeLessThanOrEqual(QUERY_BUDGET);
    expect(search.endsWith("&sort=code")).toBe(true);
    expect(parseFilters(search).facets.service.length).toBeGreaterThan(10);
  });

  it("cuts a long query between characters and never writes more values than it reads back", () => {
    const filters = { ...emptyFilters(), q: "a".repeat(99) + "😀" + "tail" };
    const search = toSearch(filters);
    expect(parseFilters(search).q).toBe("a".repeat(99) + "😀");
    const many = emptyFilters();
    many.facets.topic = Array.from({ length: 60 }, (_, index) => `t${index}`);
    expect(parseFilters(toSearch(many)).facets.topic).toEqual(many.facets.topic.slice(0, 40));
    expect(toSearch(many).split(",").length).toBe(40);
  });

  it("matches words, facets and flags together", () => {
    expect(applyFilters(ALL, { ...emptyFilters(), q: "agentcore" }, NONE)).toEqual([A]);
    expect(applyFilters(ALL, { ...emptyFilters(), q: "ada" }, NONE)).toEqual([B]);
    expect(applyFilters(ALL, { ...emptyFilters(), q: "bedrock agentcore" }, NONE)).toEqual([A]);
    expect(applyFilters(ALL, toggleFacet(emptyFilters(), "day", "2026-12-02"), NONE)).toEqual([A]);
    expect(applyFilters(ALL, toggleFacet(emptyFilters(), "venue", "mgm-grand"), NONE)).toEqual([A, B]);
    const either = toggleFacet(toggleFacet(emptyFilters(), "level", "300"), "level", "400");
    expect(applyFilters(ALL, either, NONE)).toEqual([A, B]);
    expect(applyFilters(ALL, toggleFacet(either, "topic", "compute"), NONE)).toEqual([B]);
    expect(applyFilters(ALL, { ...emptyFilters(), newOnly: true }, NONE)).toEqual([B]);
    expect(applyFilters(ALL, { ...emptyFilters(), pinnedOnly: true }, new Set(["2026-KEY002"]))).toEqual([C]);
    expect(toggleFacet(either, "level", "300").facets.level).toEqual(["400"]);
  });

  it("counts each option against the other filters", () => {
    const filters = toggleFacet(emptyFilters(), "level", "300");
    expect(facetCounts(ALL, filters, NONE, "level")).toEqual(new Map([["300", 1], ["400", 1]]));
    expect(facetCounts(ALL, filters, NONE, "topic")).toEqual(new Map([["artificial-intelligence", 1]]));
  });

  it("sorts by time, code, score and length", () => {
    expect(sortSessions(ALL, "time", {}).map((s) => s.key)).toEqual(["2026-CMP307", "2026-AIM331", "2026-KEY002"]);
    expect(sortSessions(ALL, "time", { day: "2026-12-02" })[0]).toBe(A);
    expect(sortSessions(ALL, "code", {}).map((s) => s.key)).toEqual(["2026-AIM331", "2026-CMP307", "2026-KEY002"]);
    expect(sortSessions(ALL, "match", { scores: new Map([["2026-KEY002", 5], ["2026-AIM331", 2]]) })[0]).toBe(C);
    const long = session("X1", { video: { id: "v", durationSec: 3600 } });
    expect(sortSessions([A, long], "length", {})[0]).toBe(long);
  });

  it("names tag values", () => {
    const label = makeLabels({ topic: [{ id: "compute", label: "컴퓨팅" }], service: [], role: [], industry: [], interest: [],
      type: [], venue: [], level: [{ id: 300, label: "300 – 고급" }], day: [] });
    expect(label("topic", "compute")).toBe("컴퓨팅");
    expect(label("level", 300)).toBe("300 – 고급");
    expect(label("topic", "unknown-tag")).toBe("unknown-tag");
  });
});
