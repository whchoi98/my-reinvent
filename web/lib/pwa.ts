import { MONTH_ID } from "./news";
import { YEARS, indexUrl, labelsUrl, newsIndexUrl, newsMonthUrl, type Lang } from "./site";

/** Background of the header band (light theme); used for the manifest and the browser bar. */
export const THEME_COLOR = "#232f3e";
/** The same band in the dark theme. */
export const THEME_COLOR_DARK = "#1a2532";

/** Same-origin paths the service worker stores ahead of time after the first visit. */
export function warmUrls(lang: Lang): string[] {
  const urls: string[] = [`/${lang}`, `/${lang}/2025`];
  for (const year of YEARS) {
    urls.push(
      `/${lang}/${year}/sessions`,
      `/${lang}/${year}/agenda`,
      `/${lang}/${year}/whats-new`,
      indexUrl(year, lang),
      labelsUrl(year, lang),
      newsIndexUrl(year),
    );
  }
  // Only 2026 has the venue map; it reads the index of 2026, which is warmed above.
  urls.push(`/${lang}/2026/map`);
  return [...new Set(urls)];
}

/** Months of an index whose files are stored for offline use: the default What's New list shows these three. */
const WARM_MONTHS = 3;

/**
 * The month files the default What's New list of a year reads, from that year's index (as fetched, so not
 * trusted): the three newest months. An index without a known year or a months array names none, and an id
 * that is not "YYYY-MM" is left out.
 */
export function warmMonthUrls(index: unknown): string[] {
  if (typeof index !== "object" || index === null) return [];
  const { year, months } = index as { year?: unknown; months?: unknown };
  const known = YEARS.find((candidate) => candidate === year);
  if (known === undefined || !Array.isArray(months)) return [];
  return months.slice(0, WARM_MONTHS)
    .map((month: unknown) => (typeof month === "object" && month !== null ? (month as { id?: unknown }).id : undefined))
    .filter((id): id is string => typeof id === "string" && MONTH_ID.test(id))
    .map((id) => newsMonthUrl(known, id));
}
