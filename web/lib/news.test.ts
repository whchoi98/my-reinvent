import { describe, expect, it } from "vitest";

import { activePeriod, filterNews, groupNews, isFresh, parseNewsQuery, resolveSpan, toNewsSearch } from "./news";
import type { NewsItem } from "./types";

const item = (id: string, date: string, categories: string[], ko: string, en: string, products: string[] = []): NewsItem => ({
  id, date, url: `https://aws.amazon.com/${id}/`, title: { ko, en }, summary: { ko: `${ko} 요약`, en: `${en} summary` },
  categories, products, sessions: [],
});
const A = item("a", "2026-11-17", ["analytics"], "EMR Serverless 최적화 에이전트", "Spark optimization agent", ["amazon-emr"]);
const B = item("b", "2026-11-17", ["compute", "analytics"], "M8g 인스턴스 출시", "M8g instances");
const C = item("c", "2026-11-16", ["compute"], "Lambda 실행 시간 연장", "Longer Lambda runs", ["aws-lambda"]);
const CATEGORIES = [
  { id: "analytics", label: { ko: "분석", en: "Analytics" }, count: 2 },
  { id: "compute", label: { ko: "컴퓨팅", en: "Compute" }, count: 2 },
];

describe("news", () => {
  it("filters by words in either title, the summary and the products, and by category", () => {
    expect(filterNews([A, B, C], { q: "lambda", category: "", lang: "ko" })).toEqual([C]);
    expect(filterNews([A, B, C], { q: "spark", category: "", lang: "ko" })).toEqual([A]);
    expect(filterNews([A, B, C], { q: "출시", category: "", lang: "en" })).toEqual([B]);
    expect(filterNews([A, B, C], { q: "amazon emr", category: "", lang: "ko" })).toEqual([A]);
    expect(filterNews([A, B, C], { q: "", category: "compute", lang: "ko" })).toEqual([B, C]);
    expect(filterNews([A, B, C], { q: "m8g", category: "analytics", lang: "ko" })).toEqual([B]);
  });

  it("keeps the order of the items inside a date", () => {
    const D = item("d", "2026-11-16", ["compute"], "D", "D");
    const E = item("e", "2026-11-17", ["compute"], "E", "E");
    expect(groupNews([B, C, A, D, E], "date", CATEGORIES)).toEqual([
      { id: "2026-11-17", items: [B, A, E] }, { id: "2026-11-16", items: [C, D] },
    ]);
  });

  it("builds the search text of a list once per language, however often it is filtered", () => {
    let reads = 0;
    const counted = (base: NewsItem): NewsItem => {
      const copy = { ...base };
      Object.defineProperty(copy, "title", { get: () => { reads += 1; return base.title; } });
      return copy;
    };
    const list = [counted(A), counted(B), counted(C)];
    for (const q of ["l", "la", "lam", "lambda"]) filterNews(list, { q, category: "", lang: "ko" });
    expect(reads).toBe(6); // two reads of the title per item, once
    expect(filterNews(list, { q: "lambda", category: "", lang: "ko" }).map((found) => found.id)).toEqual(["c"]);
    filterNews(list, { q: "summary", category: "", lang: "en" });
    expect(reads).toBe(12);
    expect(filterNews(list, { q: "summary", category: "", lang: "en" }).map((found) => found.id)).toEqual(["a", "b", "c"]);
    // A list that was changed in place gets new search text.
    list.push(counted(item("d", "2026-11-15", [], "Lambda 새 기능", "Lambda feature")));
    expect(filterNews(list, { q: "lambda", category: "", lang: "ko" }).map((found) => found.id)).toEqual(["c", "d"]);
  });

  it("groups by date, newest first", () => {
    expect(groupNews([A, B, C], "date", CATEGORIES)).toEqual([
      { id: "2026-11-17", items: [A, B] }, { id: "2026-11-16", items: [C] },
    ]);
  });

  it("groups by category in the file's order and repeats an item under each of its categories", () => {
    expect(groupNews([A, B, C], "category", CATEGORIES)).toEqual([
      { id: "analytics", items: [A, B] }, { id: "compute", items: [B, C] },
    ]);
  });
});

const NONE = { period: "", from: "", to: "" };
const base = { q: "", category: "", group: "date" as const };
const MONTHS = ["2026-11", "2026-10", "2026-09", "2026-08"];

describe("news period", () => {
  it("filters by the date range, the end date included", () => {
    expect(filterNews([A, B, C], { q: "", category: "", lang: "ko", from: "2026-11-17" })).toEqual([A, B]);
    expect(filterNews([A, B, C], { q: "", category: "", lang: "ko", to: "2026-11-16" })).toEqual([C]);
    expect(filterNews([A, B, C], { q: "", category: "", lang: "ko", from: "2026-11-16", to: "2026-11-17" })).toEqual([A, B, C]);
    expect(filterNews([A, B, C], { q: "", category: "", lang: "ko", from: "", to: "" })).toEqual([A, B, C]);
  });

  it("takes the three newest months by default", () => {
    expect(resolveSpan({ ...base, ...NONE }, MONTHS, "2026-11-18")).toEqual({ months: ["2026-11", "2026-10", "2026-09"], from: "", to: "" });
    expect(resolveSpan({ ...base, ...NONE }, ["2025-02", "2025-01"], "2026-11-18")).toEqual({ months: ["2025-02", "2025-01"], from: "", to: "" });
    expect(resolveSpan({ ...base, ...NONE }, [], "2026-11-18")).toEqual({ months: [], from: "", to: "" });
  });

  it("takes every month for all, and one month for a month of the index", () => {
    expect(resolveSpan({ ...base, ...NONE, period: "all" }, MONTHS, "2026-11-18")).toEqual({ months: MONTHS, from: "", to: "" });
    expect(resolveSpan({ ...base, ...NONE, period: "2026-09" }, MONTHS, "2026-11-18")).toEqual({ months: ["2026-09"], from: "", to: "" });
    // A month the index does not have falls back to the default.
    expect(resolveSpan({ ...base, ...NONE, period: "2024-01" }, MONTHS, "2026-11-18").months).toEqual(MONTHS.slice(0, 3));
  });

  it("starts 7d six days before today, across a month border", () => {
    expect(resolveSpan({ ...base, ...NONE, period: "7d" }, MONTHS, "2026-11-18")).toEqual({ months: ["2026-11"], from: "2026-11-12", to: "" });
    expect(resolveSpan({ ...base, ...NONE, period: "7d" }, MONTHS, "2026-11-03")).toEqual({ months: ["2026-11", "2026-10"], from: "2026-10-28", to: "" });
  });

  it("takes the months a range touches, and the range wins over the period", () => {
    expect(resolveSpan({ ...base, period: "all", from: "2026-09-20", to: "2026-10-02" }, MONTHS, "2026-11-18"))
      .toEqual({ months: ["2026-10", "2026-09"], from: "2026-09-20", to: "2026-10-02" });
    expect(resolveSpan({ ...base, period: "", from: "2026-10-05", to: "" }, MONTHS, "2026-11-18"))
      .toEqual({ months: ["2026-11", "2026-10"], from: "2026-10-05", to: "" });
    expect(resolveSpan({ ...base, period: "", from: "", to: "2026-09-30" }, MONTHS, "2026-11-18"))
      .toEqual({ months: ["2026-09", "2026-08"], from: "", to: "2026-09-30" });
  });

  it("drops a malformed date and a reversed range", () => {
    expect(resolveSpan({ ...base, period: "all", from: "2026-13-40", to: "" }, MONTHS, "2026-11-18").months).toEqual(MONTHS);
    expect(resolveSpan({ ...base, ...NONE, from: "2026-11-10", to: "2026-10-01" }, MONTHS, "2026-11-18"))
      .toEqual({ months: MONTHS.slice(0, 3), from: "", to: "" });
  });

  it("tells which chip is pressed", () => {
    expect(activePeriod({ ...base, ...NONE }, MONTHS)).toBe("default");
    expect(activePeriod({ ...base, ...NONE, period: "7d" }, MONTHS)).toBe("7d");
    expect(activePeriod({ ...base, ...NONE, period: "all" }, MONTHS)).toBe("all");
    expect(activePeriod({ ...base, ...NONE, period: "2026-10" }, MONTHS)).toBe("2026-10");
    expect(activePeriod({ ...base, ...NONE, period: "2024-01" }, MONTHS)).toBe("default");
    expect(activePeriod({ ...base, period: "all", from: "2026-10-01", to: "" }, MONTHS)).toBe("range");
  });

  it("marks today and yesterday as fresh", () => {
    expect(isFresh("2026-11-18", "2026-11-18")).toBe(true);
    expect(isFresh("2026-11-17", "2026-11-18")).toBe(true);
    expect(isFresh("2026-11-16", "2026-11-18")).toBe(false);
    expect(isFresh("2026-10-31", "2026-11-01")).toBe(true);
  });
});

describe("news query", () => {
  it("reads the words, the category and the grouping from the address", () => {
    expect(parseNewsQuery("")).toEqual({ q: "", category: "", group: "date", ...NONE });
    expect(parseNewsQuery("?q=lambda%20arm&category=compute&group=category"))
      .toEqual({ q: "lambda arm", category: "compute", group: "category", ...NONE });
    expect(parseNewsQuery("?group=other&category=Not%20an%20id")).toEqual({ q: "", category: "", group: "date", ...NONE });
  });

  it("reads the period and the range, drops what is malformed and lets the range win", () => {
    expect(parseNewsQuery("?period=all").period).toBe("all");
    expect(parseNewsQuery("?period=7d").period).toBe("7d");
    expect(parseNewsQuery("?period=2026-10").period).toBe("2026-10");
    expect(parseNewsQuery("?period=2026-13").period).toBe("");
    expect(parseNewsQuery("?period=yesterday").period).toBe("");
    expect(parseNewsQuery("?period=all&from=2026-10-01&to=2026-10-31")).toEqual({ ...base, period: "", from: "2026-10-01", to: "2026-10-31" });
    expect(parseNewsQuery("?from=2026-10-01")).toEqual({ ...base, period: "", from: "2026-10-01", to: "" });
    expect(parseNewsQuery("?from=2026-02-31&to=nope")).toEqual({ ...base, ...NONE });
    expect(parseNewsQuery("?from=2026-10-05&to=2026-10-01")).toEqual({ ...base, ...NONE });
  });

  it("still reads an old address with only the words, the category and the grouping", () => {
    expect(parseNewsQuery("?q=emr&category=analytics&group=category"))
      .toEqual({ q: "emr", category: "analytics", group: "category", ...NONE });
  });

  it("writes the period or the range, never both", () => {
    expect(toNewsSearch({ ...base, ...NONE, period: "all" })).toBe("?period=all");
    expect(toNewsSearch({ ...base, ...NONE, period: "2026-10" })).toBe("?period=2026-10");
    expect(toNewsSearch({ ...base, period: "7d", from: "2026-10-01", to: "2026-10-31" })).toBe("?from=2026-10-01&to=2026-10-31");
    expect(toNewsSearch({ ...base, ...NONE, to: "2026-10-31" })).toBe("?to=2026-10-31");
    expect(toNewsSearch({ ...base, period: "junk", from: "bad", to: "" })).toBe("");
    for (const query of [{ ...base, ...NONE, period: "7d" }, { ...base, period: "", from: "2026-10-01", to: "2026-10-31" }, { ...base, ...NONE, period: "all", q: "x" }]) {
      expect(parseNewsQuery(toNewsSearch(query))).toEqual(query);
    }
  });

  it("writes only what differs from the defaults, and nothing when all are defaults", () => {
    expect(toNewsSearch({ ...base, ...NONE })).toBe("");
    expect(toNewsSearch({ ...base, ...NONE, q: "  " })).toBe("");
    expect(toNewsSearch({ ...NONE, q: "EMR 출시", category: "analytics", group: "category" }))
      .toBe("?q=EMR%20%EC%B6%9C%EC%8B%9C&category=analytics&group=category");
  });

  it("cuts the words at 100 characters between code points, so the query stays under 1,800 characters", () => {
    const long = "😀".repeat(150);
    const read = parseNewsQuery(`?q=${encodeURIComponent(long)}`);
    expect([...read.q]).toHaveLength(100);
    expect(read.q).toBe("😀".repeat(100));
    const search = toNewsSearch({ ...NONE, q: long, category: "a".repeat(64), group: "category" });
    expect(search.length).toBeLessThan(1800);
    expect(parseNewsQuery(search)).toEqual({ ...NONE, q: "😀".repeat(100), category: "a".repeat(64), group: "category" });
    expect(parseNewsQuery(`?category=${"a".repeat(65)}`).category).toBe("");
  });
});
