import { encodeText } from "./encode";
import { matchesWords, words } from "./search";
import type { IndexSession, Slot } from "./types";

export const FACETS = ["day", "topic", "level", "type", "interest", "role", "industry", "service", "venue"] as const;
export type FacetName = (typeof FACETS)[number];
export const SORTS = ["time", "code", "match", "length"] as const;
export type Sort = (typeof SORTS)[number];
export type View = "cards" | "table";
export type Filters = {
  q: string; facets: Record<FacetName, string[]>; newOnly: boolean; pinnedOnly: boolean; sort: Sort | null; view: View;
};

/** The WAF blocks query strings over 2,048 bytes; stay well under it. */
export const QUERY_BUDGET = 1800;
const MAX_QUERY = 100;
const MAX_VALUES = 40;

/** The first characters of a query, cut between code points so an emoji is never split. */
function cut(query: string): string {
  return [...query].slice(0, MAX_QUERY).join("");
}

/** Plain code-unit order, the same in every locale. "~" sorts after letters and digits. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function emptyFilters(): Filters {
  const facets = Object.fromEntries(FACETS.map((facet) => [facet, [] as string[]])) as Record<FacetName, string[]>;
  return { q: "", facets, newOnly: false, pinnedOnly: false, sort: null, view: "cards" };
}

export function parseFilters(search: string): Filters {
  const params = new URLSearchParams(search);
  const filters = emptyFilters();
  filters.q = cut(params.get("q") ?? "");
  for (const facet of FACETS) {
    filters.facets[facet] = [...new Set((params.get(facet) ?? "").split(",").filter(Boolean))].slice(0, MAX_VALUES);
  }
  filters.newOnly = params.get("new") === "1";
  filters.pinnedOnly = params.get("pinned") === "1";
  const sort = params.get("sort");
  filters.sort = (SORTS as readonly string[]).includes(sort ?? "") ? (sort as Sort) : null;
  filters.view = params.get("view") === "table" ? "table" : "cards";
  return filters;
}

/** "?q=…&topic=a,b" or "". Facet values are dropped from the end when the string would get too long. */
export function toSearch(filters: Filters): string {
  const tail: string[] = [];
  if (filters.newOnly) tail.push("new=1");
  if (filters.pinnedOnly) tail.push("pinned=1");
  if (filters.sort) tail.push(`sort=${filters.sort}`);
  if (filters.view === "table") tail.push("view=table");
  const head: string[] = [];
  const q = cut(filters.q.trim());
  if (q) head.push(`q=${encodeText(q)}`);
  const length = (parts: string[]) => parts.reduce((sum, part) => sum + part.length + 1, 0);
  for (const facet of FACETS) {
    const values = filters.facets[facet].slice(0, MAX_VALUES).map(encodeText);
    while (values.length && length([...head, `${facet}=${values.join(",")}`, ...tail]) > QUERY_BUDGET) values.pop();
    if (values.length) head.push(`${facet}=${values.join(",")}`);
  }
  const parts = [...head, ...tail];
  return parts.length ? `?${parts.join("&")}` : "";
}

export function facetValues(session: IndexSession, facet: FacetName): string[] {
  switch (facet) {
    case "day": return [...new Set(session.times.map((slot) => slot.date))];
    case "venue": return [...new Set(session.times.flatMap((slot) => (slot.venue ? [slot.venue] : [])))];
    case "level": return session.level === null ? [] : [String(session.level)];
    case "type": return session.type === null ? [] : [session.type];
    case "topic": return session.topics;
    case "interest": return session.interests;
    case "role": return session.roles;
    case "industry": return session.industries;
    case "service": return session.services;
  }
}

/** Sessions that match the words, every facet (any value inside one facet) and the flags. `skip` leaves one facet out. */
export function applyFilters(sessions: IndexSession[], filters: Filters, pins: ReadonlySet<string>, skip?: FacetName): IndexSession[] {
  const list = words(filters.q);
  const active = FACETS.filter((facet) => facet !== skip && filters.facets[facet].length > 0);
  return sessions.filter((session) => {
    if (filters.newOnly && !session.newLaunch) return false;
    if (filters.pinnedOnly && !pins.has(session.key)) return false;
    if (list.length && !matchesWords(session, list)) return false;
    return active.every((facet) => {
      const values = facetValues(session, facet);
      return filters.facets[facet].some((wanted) => values.includes(wanted));
    });
  });
}

/** How many sessions each option of a facet would show, given the other filters. */
export function facetCounts(sessions: IndexSession[], filters: Filters, pins: ReadonlySet<string>, facet: FacetName): Map<string, number> {
  const counts = new Map<string, number>();
  for (const session of applyFilters(sessions, filters, pins, facet)) {
    for (const value of facetValues(session, facet)) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

export function toggleFacet(filters: Filters, facet: FacetName, value: string): Filters {
  const current = filters.facets[facet];
  const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value];
  return { ...filters, facets: { ...filters.facets, [facet]: next } };
}

export function activeCount(filters: Filters): number {
  return FACETS.reduce((sum, facet) => sum + filters.facets[facet].length, 0) + Number(filters.newOnly) + Number(filters.pinnedOnly);
}

/** The earliest slot, or the earliest slot on one day. */
export function firstSlot(session: IndexSession, day?: string): Slot | null {
  const slots = day ? session.times.filter((slot) => slot.date === day) : session.times;
  return slots.reduce<Slot | null>((best, slot) => (!best || slot.date + slot.start < best.date + best.start ? slot : best), null);
}

export function sortSessions(sessions: IndexSession[], sort: Sort, options: { day?: string; scores?: Map<string, number> }): IndexSession[] {
  // Sessions without a code or a slot sort last ("~").
  const compare = compareText;
  const time = (session: IndexSession) => {
    const slot = firstSlot(session, options.day);
    return slot ? slot.date + slot.start : "~";
  };
  const code = (session: IndexSession) => session.code ?? `~${session.title}`;
  const byCode = (a: IndexSession, b: IndexSession) => compare(code(a), code(b)) || compare(a.key, b.key);
  const byTime = (a: IndexSession, b: IndexSession) => compare(time(a), time(b)) || byCode(a, b);
  const score = (session: IndexSession) => options.scores?.get(session.key) ?? 0;
  const order: Record<Sort, (a: IndexSession, b: IndexSession) => number> = {
    time: byTime,
    code: byCode,
    match: (a, b) => score(b) - score(a) || byTime(a, b),
    length: (a, b) => (b.video?.durationSec ?? 0) - (a.video?.durationSec ?? 0) || byCode(a, b),
  };
  return [...sessions].sort(order[sort]);
}
