import { encodeText } from "./encode";
import type { Lang } from "./site";
import type { NewsItem, WhatsNewFile } from "./types";

export type NewsGroup = { id: string; items: NewsItem[] };
export type GroupBy = "date" | "category";
export type NewsQuery = { q: string; category: string; group: GroupBy };

const MAX_QUERY = 100;
const CATEGORY_ID = /^[a-z0-9-]{1,64}$/;

function haystack(item: NewsItem, lang: Lang): string {
  return [item.title.ko, item.title.en, item.summary[lang], item.products.join(" ").replaceAll("-", " ")].join(" ").toLowerCase();
}

export function filterNews(items: NewsItem[], options: { q: string; category: string; lang: Lang }): NewsItem[] {
  const words = options.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  return items.filter((item) => {
    if (options.category && !item.categories.includes(options.category)) return false;
    if (!words.length) return true;
    const target = haystack(item, options.lang);
    return words.every((word) => target.includes(word));
  });
}

/** Groups in display order: dates newest first, or categories in the order of the file. Empty groups are left out. */
export function groupNews(items: NewsItem[], by: GroupBy, categories: WhatsNewFile["categories"]): NewsGroup[] {
  if (by === "date") {
    const dates = [...new Set(items.map((item) => item.date))].sort().reverse();
    return dates.map((date) => ({ id: date, items: items.filter((item) => item.date === date) }));
  }
  return categories
    .map((category) => ({ id: category.id, items: items.filter((item) => item.categories.includes(category.id)) }))
    .filter((group) => group.items.length > 0);
}

/** The first characters of the words, cut between code points so an emoji is never split. */
function cut(q: string): string {
  return [...q].slice(0, MAX_QUERY).join("");
}

/** "?q=…&category=…&group=category" from the address. Anything that does not look right falls back to the default. */
export function parseNewsQuery(search: string): NewsQuery {
  const params = new URLSearchParams(search);
  const category = params.get("category") ?? "";
  return {
    q: cut(params.get("q") ?? ""),
    category: CATEGORY_ID.test(category) ? category : "",
    group: params.get("group") === "category" ? "category" : "date",
  };
}

/** The query string for the address, or "" for the defaults. At most about 1,300 characters. */
export function toNewsSearch(query: NewsQuery): string {
  const parts: string[] = [];
  const q = cut(query.q.trim());
  if (q) parts.push(`q=${encodeText(q)}`);
  if (CATEGORY_ID.test(query.category)) parts.push(`category=${query.category}`);
  if (query.group === "category") parts.push("group=category");
  return parts.length ? `?${parts.join("&")}` : "";
}
