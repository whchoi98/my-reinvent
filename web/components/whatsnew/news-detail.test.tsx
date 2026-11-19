import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { Insight, NewsDetailFile, NewsIndexFile, NewsItem } from "@/lib/types";

import { NewsDetailBody, validInsight } from "./news-detail";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

const insight = (tag: string): Insight => ({
  headline: `Headline ${tag}`, benefit: `Benefit ${tag}`, lead: [`Lead one ${tag}`, `Lead two ${tag}`],
  features: [
    { title: `Group A ${tag}`, points: ["a1", "a2"] },
    { title: `Group B ${tag}`, points: ["b1"] },
  ],
  regions: `Regions text ${tag}`, pricing: `Pricing text ${tag}`, oneLine: `One line ${tag}`, takeaway: [`Take one ${tag}`, `Take two ${tag}`],
});
const detail = (extra: Partial<NewsDetailFile> = {}): NewsDetailFile => ({
  id: "abc-1", year: 2026, date: "2026-11-17", url: "https://aws.amazon.com/about-aws/whats-new/2026/11/abc/",
  title: { ko: "한국어 제목", en: "English title" }, summary: { ko: "한국어 요약", en: "English summary" },
  categories: ["compute", "unknown-id"], products: [], insight: { ko: insight("ko"), en: insight("en") }, sessions: [], ...extra,
});
const INDEX: NewsIndexFile = {
  year: 2026, range: { from: "2026-01-01", to: "2026-11-18" }, updatedAt: "2026-11-18T00:00:00+00:00", total: 1,
  categories: [{ id: "compute", label: { ko: "컴퓨팅", en: "Compute" }, count: 1 }], months: [], latest: [],
};
const render = (file: NewsDetailFile, lang: "ko" | "en", categories: NewsIndexFile["categories"] | null = INDEX.categories, latest: NewsItem[] | null = null) =>
  renderToStaticMarkup(<NewsDetailBody item={file} lang={lang} year={2026} categories={categories} latest={latest} />);
const other = (id: string, date: string, ko: string): NewsItem => ({
  id, date, url: "https://aws.amazon.com/about-aws/whats-new/x/", title: { ko, en: `${ko} (en)` }, summary: { ko: "", en: "" },
  categories: [], products: [], sessions: [],
});

const at = (html: string, needle: string) => {
  const position = html.indexOf(needle);
  expect(position, needle).toBeGreaterThanOrEqual(0);
  return position;
};

describe("NewsDetailBody", () => {
  it.each([["ko", "주요 특징", "지원 리전", "가격", "한 줄 요약", "핵심", "AWS 원문 보기", "발표일"] as const,
    ["en", "Key features", "Regions", "Pricing", "In one line", "Why it matters", "Read the original on AWS", "Announced"] as const])(
    "lays out the write-up in order (%s)", (lang, features, regions, pricing, one, takeaway, original, announced) => {
      const html = render(detail(), lang);
      const tag = lang;
      const order = [
        at(html, announced), at(html, `<h1>Headline ${tag}`), at(html, `Benefit ${tag}`), at(html, `Lead one ${tag}`),
        at(html, features), at(html, `Group A ${tag}`), at(html, `Group B ${tag}`), at(html, regions), at(html, `Regions text ${tag}`),
        at(html, pricing), at(html, `Pricing text ${tag}`), at(html, one), at(html, `One line ${tag}`),
        at(html, takeaway), at(html, `Take two ${tag}`), at(html, original), at(html, "AI"),
      ];
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(html.match(/<h3>/g)).toHaveLength(2);
      expect(html).toContain('<time dateTime="2026-11-17">');
      expect(html).toContain('href="https://aws.amazon.com/about-aws/whats-new/2026/11/abc/"');
      expect(html).toContain('target="_blank"');
      expect(html).toContain('rel="noopener noreferrer"');
      expect(html).not.toContain("“");
    });

  it("shows the original title in English under the Korean headline only", () => {
    expect(render(detail(), "ko")).toContain('lang="en">English title');
    expect(render(detail(), "en")).not.toContain('lang="en">English title');
  });

  it("links category chips to the filtered list with names from the index and the id as fallback", () => {
    const html = render(detail(), "ko");
    expect(html).toContain('href="/ko/2026/whats-new?category=compute"');
    expect(html).toContain("컴퓨팅");
    expect(html).toContain("unknown-id");
    expect(render(detail(), "ko", null)).toContain(">compute<");
  });

  it("without an insight shows the title, the summary and the notice, and keeps the original link", () => {
    const html = render(detail({ insight: null }), "ko");
    expect(html).toContain("<h1>한국어 제목</h1>");
    expect(html).toContain("한국어 요약");
    expect(html).toContain("정리가 아직 준비되지 않았습니다.");
    expect(html).toContain("AWS 원문 보기");
    expect(html).not.toContain("주요 특징");
    expect(render(detail({ insight: null }), "en")).toContain("The write-up is not ready yet.");
  });

  it("leaves out the link when the address is not on AWS but still shows the address text", () => {
    const html = render(detail({ url: "https://evil.example.com/x" }), "en");
    expect(html).not.toContain('href="https://evil.example.com');
    expect(html).not.toContain("Read the original on AWS");
  });

  it("draws markup in the text as plain characters", () => {
    const bad = insight("ko");
    bad.takeaway = ["<script>alert(1)</script>"];
    bad.features = [{ title: "<img src=x>", points: ["<b>x</b>"] }];
    const html = render(detail({ insight: { ko: bad, en: bad } }), "ko");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("falls back to the plain view when the stored write-up is malformed", () => {
    const broken = { ...insight("ko"), features: "x" } as unknown as Insight;
    const html = render(detail({ insight: { ko: broken, en: broken } }), "ko");
    expect(html).toContain("정리가 아직 준비되지 않았습니다.");
    expect(html).toContain("<h1>한국어 제목</h1>");
    expect(html).toContain("AWS 원문 보기");
  });

  it("does not throw when title, summary or categories are absent", () => {
    const file = { ...detail({ insight: null }), title: undefined, summary: undefined, categories: undefined } as unknown as NewsDetailFile;
    expect(() => render(file, "en")).not.toThrow();
  });

  it("encodes the category id in the chip link", () => {
    expect(render(detail({ categories: ["a b"] }), "en")).toContain("?category=a%20b");
  });

  it("uses the wide layout of the session page: a header, then a main column and a side column", () => {
    const html = render(detail(), "ko");
    const head = at(html, 'class="dhead"'), grid = at(html, 'class="ngrid"'), main = at(html, 'class="nmain"'), side = at(html, '<aside class="nrail"');
    expect([head, at(html, "<h1>"), grid, main, side]).toEqual([head, at(html, "<h1>"), grid, main, side].sort((a, b) => a - b));
    // The write-up and the link to the original stay in the main column, the link last.
    expect(at(html, "Lead one ko")).toBeGreaterThan(main);
    expect(at(html, "AWS 원문 보기")).toBeLessThan(side);
  });

  it("lists the date and the categories in the side column", () => {
    const html = render(detail(), "ko");
    const side = html.slice(at(html, '<aside class="nrail"'));
    expect(side).toContain("공지 정보");
    expect(side).toContain("2026년 11월 17일");
    expect(side).toContain("컴퓨팅");
    expect(render(detail(), "en").slice(at(render(detail(), "en"), '<aside class="nrail"'))).toContain("About this announcement");
  });

  it("links the latest other announcements in the side column, six at most", () => {
    const latest = [
      other("abc-1", "2026-11-17", "지금 보는 공지"), other("def-2", "2026-11-16", "다른 공지 하나"), other("Bad Id", "2026-11-15", "주소가 될 수 없는 id"),
      ...Array.from({ length: 7 }, (_, i) => other(`more-${i}`, "2026-11-14", `공지 ${i}`)),
    ];
    const html = render(detail(), "ko", INDEX.categories, latest);
    const side = html.slice(at(html, '<aside class="nrail"'));
    expect(side).toContain("최근 공지");
    expect(side).toContain('href="/ko/2026/whats-new/def-2"');
    expect(side).toContain("다른 공지 하나");
    expect(side).not.toContain("지금 보는 공지");
    expect(side).not.toContain("주소가 될 수 없는 id");
    expect(side.match(/<li>/g)).toHaveLength(6);
    expect(render(detail(), "en", INDEX.categories, latest)).toContain("다른 공지 하나 (en)");
  });

  it("leaves the latest list out when there is nothing else to show", () => {
    expect(render(detail(), "ko")).not.toContain("최근 공지");
    expect(render(detail(), "ko", INDEX.categories, [other("abc-1", "2026-11-17", "지금 보는 공지")])).not.toContain("최근 공지");
  });
});

describe("validInsight", () => {
  const good = insight("ko");
  const bad = (change: Record<string, unknown>) => ({ ...good, ...change });
  it("accepts a good write-up", () => expect(validInsight(good)).toBe(true));
  it.each([
    ["lead a string", bad({ lead: "x" })],
    ["features a string", bad({ features: "x" })],
    ["a group without points", bad({ features: [{ title: "t" }] })],
    ["a number in takeaway", bad({ takeaway: ["a", 1] })],
    ["a missing oneLine", bad({ oneLine: undefined })],
    ["null", null],
    ["an array", []],
  ])("rejects %s", (_name, value) => expect(validInsight(value)).toBe(false));
});
