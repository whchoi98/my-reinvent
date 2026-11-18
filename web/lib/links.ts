import { type FacetName, type Sort, emptyFilters, toSearch } from "./filters";
import { sectionHref } from "./nav";
import type { Lang, Year } from "./site";

export type ListLink = { q?: string; facets?: Partial<Record<FacetName, string[]>>; newOnly?: boolean; pinnedOnly?: boolean; sort?: Sort };

/** The session list with these filters. The query goes through toSearch, so it stays inside the budget. */
export function listHref(lang: Lang, year: Year, set: ListLink = {}): string {
  const filters = emptyFilters();
  filters.q = set.q ?? "";
  for (const [facet, values] of Object.entries(set.facets ?? {}) as [FacetName, string[] | undefined][]) {
    if (values) filters.facets[facet] = values;
  }
  filters.newOnly = set.newOnly ?? false;
  filters.pinnedOnly = set.pinnedOnly ?? false;
  filters.sort = set.sort ?? null;
  return sectionHref(lang, year, "sessions") + toSearch(filters);
}
