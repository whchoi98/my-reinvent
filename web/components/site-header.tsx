"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MouseEvent } from "react";

import { type Section, homeHref, langHref, parsePath, sectionHref, yearHref } from "@/lib/nav";
import { LANGS, type Lang, YEARS } from "@/lib/site";
import { text } from "@/lib/text";

import { ThemeToggle } from "./theme-toggle";

const LANG_NAMES: Record<Lang, string> = { ko: "한국어", en: "English" };

export function SiteHeader({ lang }: { lang: Lang }) {
  const pathname = usePathname();
  const place = parsePath(pathname);
  const t = text(lang);
  const nav: [Section, string][] = [
    ["sessions", t.navSessions],
    ["agenda", t.navAgenda],
    ["whats-new", t.navNews],
  ];

  /** Carries the query (the list filters) over to the other language. A plain link, so <html lang> changes too. */
  function carryQuery(event: MouseEvent<HTMLAnchorElement>, target: Lang) {
    event.currentTarget.href = langHref(pathname, target) + window.location.search;
  }

  return (
    <header className="top">
      <div className="wrap top-in">
        <Link className="brand" href={homeHref(lang, place.year)}>
          <b>re:Invent</b>
          <span>{t.brandSub}</span>
          <span className="unofficial">{t.unofficial}</span>
        </Link>
        <nav className="nav" aria-label={t.mainNav}>
          {nav.map(([section, label]) => (
            <Link
              key={section}
              href={sectionHref(lang, place.year, section)}
              aria-current={place.section === section ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="controls">
          <div className="seg" role="group" aria-label={t.yearLabel}>
            {YEARS.map((year) => (
              <Link key={year} href={yearHref(pathname, year)} aria-current={year === place.year ? "true" : undefined}>
                {year}
              </Link>
            ))}
          </div>
          <div className="seg" role="group" aria-label={t.langLabel}>
            {LANGS.map((target) => (
              <a
                key={target}
                href={langHref(pathname, target)}
                hrefLang={target}
                title={LANG_NAMES[target]}
                aria-current={target === lang ? "true" : undefined}
                onClick={(event) => carryQuery(event, target)}
              >
                {target.toUpperCase()}
              </a>
            ))}
          </div>
          <ThemeToggle lang={lang} />
        </div>
      </div>
    </header>
  );
}
