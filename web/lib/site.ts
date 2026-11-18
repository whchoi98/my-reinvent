export const LANGS = ["ko", "en"] as const;
export type Lang = (typeof LANGS)[number];

export const YEARS = [2026, 2025] as const;
export type Year = (typeof YEARS)[number];

export function isLang(value: string): value is Lang {
  return (LANGS as readonly string[]).includes(value);
}

/** Path of the session index that the pipeline publishes for one year and language. */
export function indexUrl(year: Year, lang: Lang): string {
  return `/data/${year}/index.${lang}.json`;
}

export const TEXT: Record<Lang, { title: string; notice: string; sessions: string; loading: string; failed: string }> = {
  ko: {
    title: "re:Invent 세션 안내",
    notice: "AWS 공식 사이트가 아닌 비공식 정리 사이트입니다.",
    sessions: "세션",
    loading: "불러오는 중",
    failed: "데이터를 불러오지 못했습니다",
  },
  en: {
    title: "re:Invent Session Guide",
    notice: "An unofficial guide. This is not an AWS site.",
    sessions: "sessions",
    loading: "Loading",
    failed: "Could not load the data",
  },
};
