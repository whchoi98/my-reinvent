import { DEFAULT_YEAR, type Lang, NEWS_ID, type Year, isLang, toYear } from "./site";

export type Section = "home" | "sessions" | "agenda" | "whats-new" | "map";
export type Place = { lang: Lang; year: Year; section: Section; sessionKey: string | null };

export function parsePath(pathname: string): Place {
  const [first, second, third, fourth] = pathname.split("/").filter(Boolean);
  const lang: Lang = first && isLang(first) ? first : "ko";
  const year = (second ? toYear(second) : null) ?? DEFAULT_YEAR;
  const section: Section = third === "sessions" || third === "agenda" || third === "whats-new" || third === "map" ? third : "home";
  return { lang, year, section, sessionKey: section === "sessions" && fourth ? fourth : null };
}

export function homeHref(lang: Lang, year: Year): string {
  return year === DEFAULT_YEAR ? `/${lang}` : `/${lang}/${year}`;
}

export function sectionHref(lang: Lang, year: Year, section: Section): string {
  return section === "home" ? homeHref(lang, year) : `/${lang}/${year}/${section}`;
}

export function sessionHref(lang: Lang, year: Year, key: string): string {
  return `/${lang}/${year}/sessions/${key}`;
}

/** The page of one announcement. An id that does not match NEWS_ID leads to the list instead. */
export function newsHref(lang: Lang, year: Year, id: string): string {
  if (!NEWS_ID.test(id)) return sectionHref(lang, year, "whats-new");
  return `/${lang}/${year}/whats-new/${id}`;
}

/** The same screen in another language. */
export function langHref(pathname: string, lang: Lang): string {
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length === 0) return `/${lang}`;
  parts[0] = lang;
  return `/${parts.join("/")}`;
}

/** The same section in another year. A session detail leads to that year's list. */
export function yearHref(pathname: string, year: Year): string {
  const place = parsePath(pathname);
  return sectionHref(place.lang, year, place.section);
}
