import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Loaded } from "@/lib/data";
import type { NewsQuery } from "@/lib/news";
import { text } from "@/lib/text";
import type { NewsIndexFile, NewsItem, NewsMonthFile } from "@/lib/types";

import { NewsBody, NewsEntry, PAGE } from "./whats-new";

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

// The month files are the only fetch of the screen; the test decides what the hook answers and sees what it was asked for.
const hook = vi.hoisted(() => ({ state: { status: "loading" } as unknown, urls: [] as string[] }));
vi.mock("@/lib/data", async (original) => ({
  ...(await original<typeof import("@/lib/data")>()),
  useLoadAll: (urls: string[]) => {
    hook.urls = urls;
    return { state: hook.state, retry: () => {} };
  },
}));

const TODAY = "2026-11-18";
const news = (id: string, date: string, categories: string[], extra: Partial<NewsItem> = {}): NewsItem => ({
  id, date, url: `https://aws.amazon.com/${id}/`, title: { ko: `제목 ${id}`, en: `Title ${id}` },
  summary: { ko: `요약 ${id}`, en: `Summary ${id}` }, categories, products: [], sessions: [], ...extra,
});
const CATEGORIES = [
  { id: "analytics", label: { ko: "분석", en: "Analytics" }, count: 40 },
  { id: "compute", label: { ko: "컴퓨팅", en: "Compute" }, count: 30 },
];
const names = new Map(CATEGORIES.map((item) => [item.id, item.label.ko]));
const MONTH_IDS = ["2026-11", "2026-10", "2026-09", "2026-08"];
const index = (months = MONTH_IDS): NewsIndexFile => ({
  year: 2026, range: { from: "2026-08-01", to: "2026-11-18" }, updatedAt: "2026-11-18T00:00:00+00:00", total: 1234,
  categories: CATEGORIES, months: months.map((id, position) => ({ id, count: 100 - position })), latest: [],
});
const NONE = { period: "", from: "", to: "" };
const ready = (items: NewsItem[]): Loaded<NewsMonthFile[]> => ({ status: "ready", data: [{ year: 2026, month: "2026-11", items }] });
const body = (items: NewsItem[] | Loaded<NewsMonthFile[]>, query: Partial<NewsQuery> = {}, options: { lang?: "ko" | "en"; today?: string; months?: string[] } = {}) => {
  hook.state = Array.isArray(items) ? ready(items) : items;
  return renderToStaticMarkup(
    <NewsBody index={index(options.months)} query={{ q: "", category: "", group: "date", ...NONE, ...query }} onChange={() => {}}
      lang={options.lang ?? "ko"} year={2026} today={options.today ?? TODAY} />,
  );
};

beforeEach(() => { hook.state = { status: "loading" }; hook.urls = []; });

describe("NewsEntry", () => {
  const entry = (item: NewsItem, lang: "ko" | "en" = "ko", by: "date" | "category" = "date", titles: Map<string, string> | null = null, today: string | null = TODAY) =>
    renderToStaticMarkup(<NewsEntry item={item} by={by} names={names} titles={titles} lang={lang} year={2026} today={today} t={text(lang)} />);

  it("links the title to the page of the site, not to AWS, and shows the English title under a different Korean one", () => {
    const item = news("a", "2026-11-01", ["analytics"]);
    const ko = entry(item);
    expect(ko).toContain('<a href="/ko/2026/whats-new/a">제목 a</a>');
    expect(ko).not.toContain("aws.amazon.com");
    expect(ko).not.toContain("_blank");
    expect(ko).toContain('<p class="orig" lang="en">Title a</p>');
    expect(ko).toContain("요약 a");
    expect(ko).toContain("<li>분석</li>");
    expect(entry(item, "en")).toContain('<a href="/en/2026/whats-new/a">Title a</a>');
    expect(entry(item, "en")).not.toContain("orig");
    expect(entry(news("b", "2026-11-01", [], { title: { ko: "Same", en: "Same" } }))).not.toContain("orig");
  });

  it("marks today's and yesterday's announcements as new, and no others", () => {
    const fresh = entry(news("a", "2026-11-18", []));
    expect(fresh).toContain('<h3><span class="fresh">신규</span><a href="/ko/2026/whats-new/a">제목 a</a></h3>');
    expect(entry(news("a", "2026-11-17", []), "en")).toContain('<span class="fresh">New</span>');
    expect(entry(news("a", "2026-11-16", []))).not.toContain("fresh");
    // Before the date of the visitor is known nothing is marked.
    expect(entry(news("a", "2026-11-18", []), "ko", "date", null, null)).not.toContain("fresh");
  });

  it("adds the date to the tags when grouped by category", () => {
    expect(entry(news("a", "2026-11-17", ["analytics"]), "ko", "category")).toContain('<time class="mono" dateTime="2026-11-17">11.17 (화)</time>');
  });

  it("links the sessions that are on the list, once the list is in", () => {
    const item = news("a", "2026-11-17", ["analytics"], { sessions: [
      { key: "2026-AIM331", relation: "covered", reason: { ko: "", en: "" } },
      { key: "2026-GONE1", relation: "related", reason: { ko: "", en: "" } },
      { key: "2026-ANT319", relation: "related", reason: { ko: "", en: "" } },
    ] });
    const titles = new Map([["2026-AIM331", "Agents at scale"], ["2026-ANT319", "Spark on EMR"]]);
    const html = entry(item, "ko", "date", titles);
    expect(html).toContain('<p class="meta">연결된 세션: <span><a href="/ko/2026/sessions/2026-AIM331">Agents at scale</a></span>'
      + '<span>, <a href="/ko/2026/sessions/2026-ANT319">Spark on EMR</a></span></p>');
    expect(html).not.toContain("GONE1");
    expect(entry(item)).not.toContain("연결된 세션");
  });
});

describe("NewsBody", () => {
  it("asks for the three newest months by default, and for the months of the chosen period", () => {
    body([]);
    expect(hook.urls).toEqual(["2026-11", "2026-10", "2026-09"].map((month) => `/data/whatsnew/2026/months/${month}.json`));
    body([], { period: "2026-09" });
    expect(hook.urls).toEqual(["/data/whatsnew/2026/months/2026-09.json"]);
    body([], { period: "all" });
    expect(hook.urls).toHaveLength(4);
    body([], { period: "7d" });
    expect(hook.urls).toEqual(["/data/whatsnew/2026/months/2026-11.json"]);
    body([], { from: "2026-08-10", to: "2026-09-02" });
    expect(hook.urls).toEqual(["/data/whatsnew/2026/months/2026-09.json", "/data/whatsnew/2026/months/2026-08.json"]);
  });

  it("keeps the header, the period row and the search box while the months load, and loads in the results area only", () => {
    const html = body({ status: "loading" });
    expect(html).toContain("<h1>What&#x27;s New</h1>");
    expect(html).toContain("2026년 8월 1일부터 1,234건");
    expect(html).toContain('aria-label="기간"');
    expect(html).toContain('type="search"');
    expect(html).toContain('<div class="panel state" role="status">불러오는 중</div>');
    expect(html).not.toContain("wgroup");
    expect(html).not.toContain("표시");
  });

  it("shows a failed month load with a retry in the results area, the rest stays", () => {
    const html = body({ status: "failed" });
    expect(html).toContain('role="alert"');
    expect(html).toContain("다시 시도");
    expect(html).toContain('aria-label="기간"');
    expect(html).toContain('type="search"');
  });

  it("offers a retry for a month file the index lists but the server does not have yet", () => {
    const html = body({ status: "missing" });
    expect(html).toContain('role="alert"');
    expect(html).toContain('<button type="button" class="btn">다시 시도</button>');
    expect(html).toContain("데이터를 불러오지 못했습니다");
    expect(html).not.toContain("찾는 내용이 없습니다");
  });

  it("presses the all-dates chip, where the focus goes, once all dates are searched from the empty result", () => {
    const html = body([news("a", "2026-11-17", ["analytics"])], { q: "nothing here", period: "all" });
    expect(html).toContain('<button type="button" class="chip" aria-pressed="true">전체 기간</button>');
    expect(html.match(/aria-pressed="true">[^<]*<\/button>/g)?.filter((chip) => chip.includes("기간") || chip.includes("최근"))).toEqual([
      'aria-pressed="true">전체 기간</button>',
    ]);
    expect(html).not.toContain("전체 기간에서 찾기");
  });

  it("draws the period row: chips for the default, 7 days, each month and all dates, and two date inputs", () => {
    const html = body([]);
    expect(html).toContain('<div class="chips pchips" role="group" aria-label="기간">');
    expect(html).toContain('<button type="button" class="chip" aria-pressed="true">최근 3개월</button>');
    expect(html).toContain('<button type="button" class="chip" aria-pressed="false">최근 7일</button>');
    expect(html).toContain('aria-pressed="false">11월 <span class="mono">100</span></button>');
    expect(html).toContain('aria-pressed="false">8월 <span class="mono">97</span></button>');
    expect(html).toContain('<button type="button" class="chip" aria-pressed="false">전체 기간</button>');
    expect(html.indexOf("11월 <span")).toBeLessThan(html.indexOf("8월 <span"));
    expect(html).toContain('<input type="date" min="2026-08-01" max="2026-11-18" value=""');
    expect(html).toContain("<span>시작일</span>");
    expect(html).toContain("<span>종료일</span>");
    const en = body([], {}, { lang: "en" });
    expect(en).toContain(">Last 3 months</button>");
    expect(en).toContain('aria-pressed="false">Nov <span class="mono">100</span></button>');
    expect(en).toContain(">All dates</button>");
    expect(en).toContain("<span>From</span>");
  });

  it("presses the chip of the period, and none of them for a date range", () => {
    expect(body([], { period: "2026-10" })).toContain('aria-pressed="true">10월 <span class="mono">99</span></button>');
    expect(body([], { period: "all" })).toContain('<button type="button" class="chip" aria-pressed="true">전체 기간</button>');
    expect(body([], { period: "7d" })).toContain('<button type="button" class="chip" aria-pressed="true">최근 7일</button>');
    const range = body([], { from: "2026-09-02", to: "2026-09-20" });
    expect(range).not.toContain('class="chip" aria-pressed="true">최근');
    expect(range).not.toContain('class="chip" aria-pressed="true">전체 기간');
    expect(range).toContain('value="2026-09-02"');
    expect(range).toContain('value="2026-09-20"');
    // An old address with a month the index does not have shows the default.
    expect(body([], { period: "2020-01" })).toContain('<button type="button" class="chip" aria-pressed="true">최근 3개월</button>');
  });

  it("offers 7 days only when the newest month is this month or the one before", () => {
    expect(body([], {}, { months: ["2026-11", "2026-10"] })).toContain("최근 7일");
    expect(body([], {}, { months: ["2026-10", "2026-09"] })).toContain("최근 7일");
    expect(body([], {}, { months: ["2026-09", "2026-08"] })).not.toContain("최근 7일");
    expect(body([], {}, { months: ["2025-12", "2025-11"] })).not.toContain("최근 7일");
  });

  it("wraps the month chips: the period row is not the scrolling chip row of the categories", () => {
    const html = body([]);
    expect(html).toContain('class="chips pchips"');
    expect(html).toContain('class="chips wchips"');
  });

  it("counts the category chips from the months that came, with the names of the index", () => {
    const html = body([news("a", "2026-11-17", ["analytics"]), news("b", "2026-11-17", ["analytics", "compute"]), news("c", "2026-11-16", [])]);
    expect(html).toContain('>분석 <span class="mono">2</span></button>');
    expect(html).toContain('>컴퓨팅 <span class="mono">1</span></button>');
  });

  it("leaves out a category with nothing in the chosen period, unless it is the chosen one", () => {
    const items = [news("a", "2026-11-17", ["analytics"])];
    const html = body(items);
    expect(html).toContain('>분석 <span class="mono">1</span></button>');
    expect(html).not.toContain(">컴퓨팅 <span");
    const chosen = body(items, { category: "compute" });
    expect(chosen).toContain('aria-pressed="true">컴퓨팅 <span class="mono">0</span></button>');
  });

  it(`draws ${PAGE} announcements at first and offers the rest`, () => {
    const many = Array.from({ length: PAGE + 20 }, (_, position) => news(`n${position}`, position < 50 ? "2026-11-10" : "2026-11-09", ["compute"]));
    const html = body(many);
    expect(html.match(/class="witem"/g)).toHaveLength(PAGE);
    expect(html).toContain("2026년 8월 1일부터 1,234건 · 100건 표시");
    expect(html).toContain('<time class="mono" dateTime="2026-11-10">11.10 (화)</time><small>50건</small>');
    expect(html).toContain('<time class="mono" dateTime="2026-11-09">11.09 (월)</time><small>50건</small>');
    expect(html).toContain("20개 더 보기");
  });

  it("keeps only the dates of a range, the end date included", () => {
    const items = [news("a", "2026-11-17", []), news("b", "2026-11-10", []), news("c", "2026-11-05", [])];
    const html = body(items, { from: "2026-11-06", to: "2026-11-10" });
    expect(html.match(/class="witem"/g)).toHaveLength(1);
    expect(html).toContain("제목 b");
    expect(html).toContain("1건 표시");
    const seven = body(items, { period: "7d" });
    // Six days before the 18th is the 12th.
    expect(seven).toContain("제목 a");
    expect(seven).not.toContain("제목 b");
    expect(seven).not.toContain("제목 c");
  });

  it("offers to search all dates when nothing matches, unless all dates were already searched", () => {
    const empty = body([news("a", "2026-11-17", ["analytics"])], { q: "nothing here" });
    expect(empty).toContain('<div class="empty"><b>조건에 맞는 공지가 없습니다</b>검색어나 분류를 바꿔 보세요.');
    expect(empty).toContain(">전체 기간에서 찾기</button>");
    expect(empty).toContain("0건 표시");
    expect(empty).not.toContain("wgroup");
    expect(body([], { period: "2026-09", q: "x" }, { lang: "en" })).toContain(">Search all dates</button>");
    expect(body([], { from: "2026-09-01", to: "2026-09-02" })).toContain("전체 기간에서 찾기");
    expect(body([], { period: "all", q: "x" })).not.toContain("전체 기간에서 찾기");
  });

  it("groups by category, and shows only the chosen category's group", () => {
    const items = [news("a", "2026-11-17", ["analytics"]), news("b", "2026-11-17", ["compute", "analytics"]), news("c", "2026-11-16", ["compute"])];
    const all = body(items, { group: "category" });
    expect(all.match(/class="witem"/g)).toHaveLength(4);
    expect(all).toContain("<h2>분석<small>2건</small></h2>");
    expect(all).toContain("<h2>컴퓨팅<small>2건</small></h2>");
    expect(all).toContain('<button type="button" class="chip" aria-pressed="true">전체</button>');
    const one = body(items, { group: "category", category: "compute" });
    expect(one.match(/class="witem"/g)).toHaveLength(2);
    expect(one).not.toContain("<h2>분석");
    expect(one).toContain('aria-pressed="true">컴퓨팅 <span class="mono">2</span></button>');
  });

  it("shows everything for a category the index does not have", () => {
    const html = body([news("a", "2026-11-17", ["analytics"])], { category: "gone" });
    expect(html).toContain('<button type="button" class="chip" aria-pressed="true">전체</button>');
    expect(html.match(/class="witem"/g)).toHaveLength(1);
  });

  it("marks fresh announcements with the pinned date", () => {
    const items = [news("a", "2026-11-18", []), news("b", "2026-11-10", [])];
    expect(body(items).match(/class="fresh"/g)).toHaveLength(1);
    expect(body(items, {}, { today: "2026-11-11" }).match(/class="fresh"/g)).toHaveLength(1);
    expect(body(items, {}, { today: "2026-12-30" })).not.toContain("fresh");
  });
});
