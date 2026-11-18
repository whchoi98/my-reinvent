import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { NewsQuery } from "@/lib/news";
import { text } from "@/lib/text";
import type { NewsItem, WhatsNewFile } from "@/lib/types";

import { NewsBody, NewsEntry, PAGE } from "./whats-new";

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const news = (id: string, date: string, categories: string[], extra: Partial<NewsItem> = {}): NewsItem => ({
  id, date, url: `https://aws.amazon.com/${id}/`, title: { ko: `제목 ${id}`, en: `Title ${id}` },
  summary: { ko: `요약 ${id}`, en: `Summary ${id}` }, categories, products: [], sessions: [], ...extra,
});
const CATEGORIES = [
  { id: "analytics", label: { ko: "분석", en: "Analytics" }, count: 2 },
  { id: "compute", label: { ko: "컴퓨팅", en: "Compute" }, count: 2 },
];
const names = new Map(CATEGORIES.map((item) => [item.id, item.label.ko]));
const file = (items: NewsItem[]): WhatsNewFile => ({ year: 2026, range: { from: "2026-11-01", to: "2026-12-04" }, categories: CATEGORIES, items });
const body = (items: NewsItem[], query: Partial<NewsQuery> = {}) => renderToStaticMarkup(
  <NewsBody file={file(items)} query={{ q: "", category: "", group: "date", ...query }} onChange={() => {}} lang="ko" year={2026} />,
);

describe("NewsEntry", () => {
  it("links the title to AWS in a new tab and shows the English title under a different Korean one", () => {
    const item = news("a", "2026-11-17", ["analytics"]);
    const ko = renderToStaticMarkup(<NewsEntry item={item} by="date" names={names} titles={null} lang="ko" year={2026} t={text("ko")} />);
    expect(ko).toContain('<a href="https://aws.amazon.com/a/" target="_blank" rel="noopener noreferrer" title="AWS 원문 보기">제목 a</a>');
    expect(ko).toContain('<p class="orig" lang="en">Title a</p>');
    expect(ko).toContain("요약 a");
    expect(ko).toContain("<li>분석</li>");
    expect(ko).not.toContain("11.17");
    const en = renderToStaticMarkup(<NewsEntry item={item} by="date" names={names} titles={null} lang="en" year={2026} t={text("en")} />);
    expect(en).toContain(">Title a</a>");
    expect(en).not.toContain("orig");
    const same = news("b", "2026-11-17", [], { title: { ko: "Same", en: "Same" } });
    expect(renderToStaticMarkup(<NewsEntry item={same} by="date" names={names} titles={null} lang="ko" year={2026} t={text("ko")} />))
      .not.toContain("orig");
  });

  it("shows the title without a link when the address is not an AWS https address", () => {
    for (const url of ["javascript:alert(1)", "https://evil.example/a/", "//aws.amazon.com/a/"]) {
      const html = renderToStaticMarkup(<NewsEntry item={news("a", "2026-11-17", [], { url })} by="date" names={names} titles={null}
        lang="en" year={2026} t={text("en")} />);
      expect(html, url).toContain("<h3>Title a</h3>");
      expect(html, url).not.toContain("<a ");
    }
  });

  it("adds the date to the tags when grouped by category", () => {
    const html = renderToStaticMarkup(<NewsEntry item={news("a", "2026-11-17", ["analytics"])} by="category" names={names} titles={null}
      lang="ko" year={2026} t={text("ko")} />);
    expect(html).toContain('<time class="mono" dateTime="2026-11-17">11.17 (화)</time>');
  });

  it("links the sessions that are on the list, once the list is in", () => {
    const item = news("a", "2026-11-17", ["analytics"], { sessions: [
      { key: "2026-AIM331", relation: "covered", reason: { ko: "", en: "" } },
      { key: "2026-GONE1", relation: "related", reason: { ko: "", en: "" } },
      { key: "2026-ANT319", relation: "related", reason: { ko: "", en: "" } },
    ] });
    const titles = new Map([["2026-AIM331", "Agents at scale"], ["2026-ANT319", "Spark on EMR"]]);
    const html = renderToStaticMarkup(<NewsEntry item={item} by="date" names={names} titles={titles} lang="ko" year={2026} t={text("ko")} />);
    expect(html).toContain('<p class="meta">연결된 세션: <span><a href="/ko/2026/sessions/2026-AIM331">Agents at scale</a></span>'
      + '<span>, <a href="/ko/2026/sessions/2026-ANT319">Spark on EMR</a></span></p>');
    expect(html).not.toContain("GONE1");
    expect(renderToStaticMarkup(<NewsEntry item={item} by="date" names={names} titles={null} lang="ko" year={2026} t={text("ko")} />))
      .not.toContain("연결된 세션");
  });
});

describe("NewsBody", () => {
  it(`draws ${PAGE} announcements at first and offers the rest`, () => {
    const many = Array.from({ length: PAGE + 20 }, (_, index) => news(`n${index}`, index < 50 ? "2026-11-17" : "2026-11-16", ["compute"]));
    const html = body(many);
    expect(html.match(/class="witem"/g)).toHaveLength(PAGE);
    expect(html).toContain("2026년 11월 1일부터 100건 · 100건 표시");
    expect(html).toContain('<time class="mono" dateTime="2026-11-17">11.17 (화)</time><small>50건</small>');
    expect(html).toContain('<time class="mono" dateTime="2026-11-16">11.16 (월)</time><small>50건</small>');
    expect(html).toContain("20개 더 보기");
  });

  it("shows the empty message when nothing matches", () => {
    const html = body([news("a", "2026-11-17", ["analytics"])], { q: "nothing here" });
    expect(html).toContain('<div class="empty"><b>조건에 맞는 공지가 없습니다</b>검색어나 분류를 바꿔 보세요.</div>');
    expect(html).toContain("1건 · 0건 표시");
    expect(html).not.toContain("wgroup");
  });

  it("groups by category, and shows only the chosen category's group", () => {
    const items = [news("a", "2026-11-17", ["analytics"]), news("b", "2026-11-17", ["compute", "analytics"]), news("c", "2026-11-16", ["compute"])];
    const all = body(items, { group: "category" });
    expect(all.match(/class="witem"/g)).toHaveLength(4);
    expect(all).toContain('<h2>분석<small>2건</small></h2>');
    expect(all).toContain('<h2>컴퓨팅<small>2건</small></h2>');
    expect(all).toContain('<button type="button" class="chip" aria-pressed="true">전체</button>');
    const one = body(items, { group: "category", category: "compute" });
    expect(one.match(/class="witem"/g)).toHaveLength(2);
    expect(one).not.toContain("<h2>분석");
    expect(one).toContain('aria-pressed="true">컴퓨팅 <span class="mono">2</span></button>');
  });

  it("shows everything for a category the file does not have", () => {
    const html = body([news("a", "2026-11-17", ["analytics"])], { category: "gone" });
    expect(html).toContain('<button type="button" class="chip" aria-pressed="true">전체</button>');
    expect(html.match(/class="witem"/g)).toHaveLength(1);
  });
});
