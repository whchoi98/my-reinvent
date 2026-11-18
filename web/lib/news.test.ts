import { describe, expect, it } from "vitest";

import { filterNews, groupNews, parseNewsQuery, toNewsSearch } from "./news";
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

describe("news query", () => {
  it("reads the words, the category and the grouping from the address", () => {
    expect(parseNewsQuery("")).toEqual({ q: "", category: "", group: "date" });
    expect(parseNewsQuery("?q=lambda%20arm&category=compute&group=category"))
      .toEqual({ q: "lambda arm", category: "compute", group: "category" });
    expect(parseNewsQuery("?group=other&category=Not%20an%20id")).toEqual({ q: "", category: "", group: "date" });
  });

  it("writes only what differs from the defaults, and nothing when all are defaults", () => {
    expect(toNewsSearch({ q: "", category: "", group: "date" })).toBe("");
    expect(toNewsSearch({ q: "  ", category: "", group: "date" })).toBe("");
    expect(toNewsSearch({ q: "EMR 출시", category: "analytics", group: "category" }))
      .toBe("?q=EMR%20%EC%B6%9C%EC%8B%9C&category=analytics&group=category");
  });

  it("cuts the words at 100 characters between code points, so the query stays under 1,800 characters", () => {
    const long = "😀".repeat(150);
    const read = parseNewsQuery(`?q=${encodeURIComponent(long)}`);
    expect([...read.q]).toHaveLength(100);
    expect(read.q).toBe("😀".repeat(100));
    const search = toNewsSearch({ q: long, category: "a".repeat(64), group: "category" });
    expect(search.length).toBeLessThan(1800);
    expect(parseNewsQuery(search)).toEqual({ q: "😀".repeat(100), category: "a".repeat(64), group: "category" });
    expect(parseNewsQuery(`?category=${"a".repeat(65)}`).category).toBe("");
  });
});
