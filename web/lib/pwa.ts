import { YEARS, indexUrl, labelsUrl, newsIndexUrl, type Lang } from "./site";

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
  return [...new Set(urls)];
}
