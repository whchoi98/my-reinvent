import { encodeText } from "./encode";
import { MAX_QUERY, cutText } from "./search";
import type { Lang } from "./site";
import { addDays } from "./format";
import type { NewsItem, WhatsNewFile } from "./types";

export type NewsGroup = { id: string; items: NewsItem[] };
export type GroupBy = "date" | "category";
/** `period` is "", "all", "7d" or a month id; `from` and `to` are dates, "" when open. A range wins over the period. */
export type NewsQuery = { q: string; category: string; group: GroupBy; period: string; from: string; to: string };

const CATEGORY_ID = /^[a-z0-9-]{1,64}$/;
/** A month of the index, "2026-11". */
export const MONTH_ID = /^\d{4}-(0[1-9]|1[0-2])$/;
const cut = (q: string): string => cutText(q, MAX_QUERY);

function haystack(item: NewsItem, lang: Lang): string {
  return [item.title.ko, item.title.en, item.summary[lang], item.products.join(" ").replaceAll("-", " ")].join(" ").toLowerCase();
}

// The search text of every item of a list, made once per list and language: each keystroke filters the
// same list again, and a whole year holds thousands of announcements. A list is not changed after it is
// made; one whose length changed anyway gets its text made again.
const haystacks = new WeakMap<NewsItem[], Partial<Record<Lang, string[]>>>();

function haystacksOf(items: NewsItem[], lang: Lang): string[] {
  let byLang = haystacks.get(items);
  if (!byLang) {
    byLang = {};
    haystacks.set(items, byLang);
  }
  let made = byLang[lang];
  if (!made || made.length !== items.length) {
    made = items.map((item) => haystack(item, lang));
    byLang[lang] = made;
  }
  return made;
}

/** A real calendar date as "YYYY-MM-DD". */
function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;
}

/** The date range of the query: a malformed date is dropped, and a range that ends before it starts is dropped whole. */
function cleanRange(from: string, to: string): { from: string; to: string } {
  const range = { from: isDate(from) ? from : "", to: isDate(to) ? to : "" };
  return range.from && range.to && range.from > range.to ? { from: "", to: "" } : range;
}

export function filterNews(items: NewsItem[], options: { q: string; category: string; lang: Lang; from?: string; to?: string }): NewsItem[] {
  const words = options.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  const targets = words.length ? haystacksOf(items, options.lang) : null;
  return items.filter((item, position) => {
    if (options.from && item.date < options.from) return false;
    if (options.to && item.date > options.to) return false;
    if (options.category && !item.categories.includes(options.category)) return false;
    if (!targets) return true;
    return words.every((word) => targets[position].includes(word));
  });
}

/** Groups in display order: dates newest first, or categories in the order of the file. Empty groups are left out. */
export function groupNews(items: NewsItem[], by: GroupBy, categories: WhatsNewFile["categories"]): NewsGroup[] {
  if (by === "date") {
    // One pass: the items of a date keep their order.
    const byDate = new Map<string, NewsItem[]>();
    for (const item of items) {
      const group = byDate.get(item.date);
      if (group) group.push(item);
      else byDate.set(item.date, [item]);
    }
    return [...byDate].sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0)).map(([id, grouped]) => ({ id, items: grouped }));
  }
  return categories
    .map((category) => ({ id: category.id, items: items.filter((item) => item.categories.includes(category.id)) }))
    .filter((group) => group.items.length > 0);
}

/** The months to fetch (ids of the index, newest first) and the date range to keep, "" for an open end. `today` is "YYYY-MM-DD". */
export function resolveSpan(query: NewsQuery, months: string[], today: string): { months: string[]; from: string; to: string } {
  const range = cleanRange(query.from, query.to);
  if (range.from || range.to) {
    const first = range.from.slice(0, 7), last = range.to.slice(0, 7);
    return { months: months.filter((id) => (!first || id >= first) && (!last || id <= last)), ...range };
  }
  if (query.period === "all") return { months, from: "", to: "" };
  if (query.period === "7d") {
    const from = addDays(today, -6);
    return { months: months.filter((id) => id >= from.slice(0, 7)), from, to: "" };
  }
  if (MONTH_ID.test(query.period) && months.includes(query.period)) return { months: [query.period], from: "", to: "" };
  return { months: months.slice(0, 3), from: "", to: "" };
}

/** Which period chip is pressed: "range" for dates, "all", "7d", a month id, or "default". */
export function activePeriod(query: NewsQuery, months: string[]): string {
  const range = cleanRange(query.from, query.to);
  if (range.from || range.to) return "range";
  if (query.period === "all" || query.period === "7d") return query.period;
  return MONTH_ID.test(query.period) && months.includes(query.period) ? query.period : "default";
}

/** An announcement of today or yesterday (both "YYYY-MM-DD"). */
export function isFresh(date: string, today: string): boolean {
  return date === today || date === addDays(today, -1);
}

/** "?q=…&category=…&group=category" from the address. Anything that does not look right falls back to the default. */
export function parseNewsQuery(search: string): NewsQuery {
  const params = new URLSearchParams(search);
  const category = params.get("category") ?? "";
  const period = params.get("period") ?? "";
  const range = cleanRange(params.get("from") ?? "", params.get("to") ?? "");
  const hasRange = range.from !== "" || range.to !== "";
  return {
    q: cut(params.get("q") ?? ""),
    category: CATEGORY_ID.test(category) ? category : "",
    group: params.get("group") === "category" ? "category" : "date",
    period: !hasRange && (period === "all" || period === "7d" || MONTH_ID.test(period)) ? period : "",
    ...range,
  };
}

/** The query string for the address, or "" for the defaults. At most about 1,300 characters. */
export function toNewsSearch(query: NewsQuery): string {
  const parts: string[] = [];
  const q = cut(query.q.trim());
  if (q) parts.push(`q=${encodeText(q)}`);
  if (CATEGORY_ID.test(query.category)) parts.push(`category=${query.category}`);
  if (query.group === "category") parts.push("group=category");
  const range = cleanRange(query.from, query.to);
  if (range.from || range.to) {
    if (range.from) parts.push(`from=${range.from}`);
    if (range.to) parts.push(`to=${range.to}`);
  } else if (query.period === "all" || query.period === "7d" || MONTH_ID.test(query.period)) parts.push(`period=${query.period}`);
  return parts.length ? `?${parts.join("&")}` : "";
}
