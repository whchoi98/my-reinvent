import { FACETS, type FacetName, type Filters, type Sort, emptyFilters } from "./filters";
import type { Labels } from "./labels";
import { homeHref } from "./nav";
import { EVENTS, type Lang, YEARS, type Year } from "./site";
import type { Text } from "./text";
import type { Facets, Option } from "./types";

/** Rows drawn at first and added by each "show more". */
export const PAGE_SIZE = 60;
/** A facet with more options than this gets a name search and lists its options by count. */
export const FIND_OVER = 12;

export function sortChoices(year: Year): Sort[] {
  return EVENTS[year].hasSchedule ? ["time", "code", "match"] : ["code", "length", "match"];
}

/** The chosen sort when the year offers it, otherwise the year's first choice. */
export function currentSort(year: Year, chosen: Sort | null): Sort {
  const choices = sortChoices(year);
  return chosen && choices.includes(chosen) ? chosen : choices[0];
}

export function sortName(t: Text, sort: Sort): string {
  return { time: t.sortTime, code: t.sortCode, match: t.sortMatch, length: t.sortLength }[sort];
}

export function facetName(t: Text, facet: FacetName): string {
  return {
    day: t.facetDay, topic: t.facetTopic, level: t.facetLevel, type: t.facetType, interest: t.facetInterest,
    role: t.facetRole, industry: t.facetIndustry, service: t.facetService, venue: t.facetVenue,
  }[facet];
}

/** The day whose slot the rows show: the chosen day when exactly one is chosen. */
export function chosenDay(filters: Filters): string | undefined {
  return filters.facets.day.length === 1 ? filters.facets.day[0] : undefined;
}

export type Chip = { id: string; name: string; without: Filters };

/** One chip per chosen flag and facet value, in the order of the filter panel. */
export function activeChips(filters: Filters, label: Labels, t: Text): Chip[] {
  const chips: Chip[] = [];
  if (filters.newOnly) chips.push({ id: "new", name: t.onlyNew, without: { ...filters, newOnly: false } });
  if (filters.pinnedOnly) chips.push({ id: "pinned", name: t.onlyPinned, without: { ...filters, pinnedOnly: false } });
  for (const facet of FACETS) {
    for (const value of filters.facets[facet]) {
      const rest = filters.facets[facet].filter((item) => item !== value);
      chips.push({ id: `${facet}:${value}`, name: label(facet, value), without: { ...filters, facets: { ...filters.facets, [facet]: rest } } });
    }
  }
  return chips;
}

/**
 * The filters without facet values the index does not offer, so a hand-made address never shows its text
 * as a chip. The same object when nothing is dropped.
 */
export function offeredOnly(filters: Filters, facets: Facets): Filters {
  let changed = false;
  const kept = { ...filters.facets };
  for (const facet of FACETS) {
    const offered = new Set(facets[facet].map((option) => String(option.id)));
    const values = filters.facets[facet].filter((value) => offered.has(value));
    if (values.length !== filters.facets[facet].length) {
      kept[facet] = values;
      changed = true;
    }
  }
  return changed ? { ...filters, facets: kept } : filters;
}

/** Every facet value and flag off; the words, the sort and the view stay. */
export function clearFilters(filters: Filters): Filters {
  return { ...emptyFilters(), q: filters.q, sort: filters.sort, view: filters.view };
}

export type Listed = { id: string; label: string; count: number };

/**
 * The options of one facet as the panel lists them. A short facet keeps the data order. A long one is
 * narrowed to names containing `find` and put in count order (ties keep the data order).
 */
export function listOptions(options: Option<string | number>[], counts: Map<string, number>, find: string): Listed[] {
  const listed = options.map((option) => ({ id: String(option.id), label: option.label, count: counts.get(String(option.id)) ?? 0 }));
  if (listed.length <= FIND_OVER) return listed;
  const wanted = find.trim().toLowerCase();
  return listed
    .filter((option) => !wanted || option.label.toLowerCase().includes(wanted))
    .sort((a, b) => b.count - a.count);
}

/** The preference form lives in the picks of a home that has a schedule. */
export function prefsHref(lang: Lang, year: Year): string {
  const target = EVENTS[year].hasSchedule ? year : (YEARS.find((candidate) => EVENTS[candidate].hasSchedule) ?? year);
  return `${homeHref(lang, target)}#pick`;
}
