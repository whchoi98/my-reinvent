"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SyntheticEvent } from "react";

import { type Section, homeHref, langHref, parsePath, sectionHref, yearHref } from "@/lib/nav";
import { LANGS, type Lang, YEARS } from "@/lib/site";
import { text } from "@/lib/text";
import { flushQueryState } from "@/lib/use-query-state";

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
    ...(place.year === 2026 ? [["map", t.navMap] as [Section, string]] : []),
  ];

  /**
   * Carries the query (the list filters) and the hash over to the other language. A plain link, so <html lang>
   * changes too. The address is set before every way a link can be followed: a click, a middle click
   * (pointerdown), "open in new tab" (contextmenu) and the keyboard (focus); a change still waiting to
   * reach the address is written first.
   */
  function carryQuery(event: SyntheticEvent<HTMLAnchorElement>, target: Lang) {
    flushQueryState();
    event.currentTarget.href = langHref(pathname, target) + window.location.search + window.location.hash;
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
                onPointerDown={(event) => carryQuery(event, target)}
                onFocus={(event) => carryQuery(event, target)}
                onContextMenu={(event) => carryQuery(event, target)}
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
