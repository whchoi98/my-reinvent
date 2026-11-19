export const LANGS = ["ko", "en"] as const;
export type Lang = (typeof LANGS)[number];

export const YEARS = [2026, 2025] as const;
export type Year = (typeof YEARS)[number];
export const DEFAULT_YEAR: Year = 2026;

export function isLang(value: string): value is Lang {
  return (LANGS as readonly string[]).includes(value);
}

export function toYear(value: string): Year | null {
  const year = YEARS.find((candidate) => String(candidate) === value);
  return year ?? null;
}

/** Session keys look like "2026-ANT319" or "2025-yt-<videoId>". */
export const KEY_PATTERN = /^\d{4}-[A-Za-z0-9_-]{1,60}$/;

export type EventInfo = { start: string; end: string; utcOffsetMinutes: number; hasSchedule: boolean };

/** Event weeks. Times in the data are local to Las Vegas (UTC-8 on these dates). */
export const EVENTS: Record<Year, EventInfo> = {
  2026: { start: "2026-11-30", end: "2026-12-04", utcOffsetMinutes: -480, hasSchedule: true },
  2025: { start: "2025-12-01", end: "2025-12-05", utcOffsetMinutes: -480, hasSchedule: false },
};

export function indexUrl(year: Year, lang: Lang): string {
  return `/data/${year}/index.${lang}.json`;
}

/** The facets of the index alone: the names of tag values, for a page that does not need the sessions. */
export function labelsUrl(year: Year, lang: Lang): string {
  return `/data/${year}/labels.${lang}.json`;
}

export function sessionUrl(year: Year, key: string): string {
  return `/data/${year}/sessions/${key}.json`;
}

/** The id of a What's New announcement, as in its file name. */
export const NEWS_ID = /^[a-z0-9-]{1,160}$/;

/** The small file of one year: counts per month and category, and the latest announcements. */
export function newsIndexUrl(year: Year): string {
  return `/data/whatsnew/${year}/index.json`;
}

/** One month of announcements, `month` as "2026-11". */
export function newsMonthUrl(year: Year, month: string): string {
  return `/data/whatsnew/${year}/months/${month}.json`;
}

export function newsItemUrl(year: Year, id: string): string {
  return `/data/whatsnew/${year}/items/${id}.json`;
}

/** Written last by the refresh job; the footer shows when it ran. Missing until the job has run once. */
export function statusUrl(): string {
  return "/data/status.json";
}
