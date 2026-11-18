"use client";

import Link from "next/link";
import { useEffect, useMemo } from "react";

import { PrefsForm } from "@/components/prefs-form";
import { SessionRow } from "@/components/session-row";
import { count } from "@/lib/format";
import type { Labels } from "@/lib/labels";
import { listHref } from "@/lib/links";
import { sectionHref } from "@/lib/nav";
import { rank } from "@/lib/recommend";
import type { Lang, Year } from "@/lib/site";
import { text } from "@/lib/text";
import type { IndexFile } from "@/lib/types";
import { usePrefs } from "@/lib/use-stored";

/** The preference form beside the four best matches. */
export function PickPanel({ index, lang, year, label }: { index: IndexFile; lang: Lang; year: Year; label: Labels }) {
  const t = text(lang);
  const [prefs] = usePrefs();
  // The list screen links to "#pick"; the section is not there yet when the browser first tries to scroll.
  useEffect(() => {
    if (window.location.hash === "#pick") document.getElementById("pick")?.scrollIntoView({ block: "start" });
  }, []);
  const ranked = useMemo(() => rank(index.sessions, prefs), [index.sessions, prefs]);
  return (
    <section className="section" id="pick" aria-labelledby="pick-h">
      <div className="section-head">
        <h2 id="pick-h">{t.pickTitle}</h2>
        <p>{t.pickSub}</p>
      </div>
      <div className="panel pick">
        <PrefsForm index={index} lang={lang} />
        <div className="pick-list" aria-live="polite">
          {ranked.length === 0 ? <p className="empty">{t.pickEmpty}</p> : (
            <>
              {ranked.slice(0, 4).map((entry) => (
                <SessionRow key={entry.session.key} session={entry.session} lang={lang} year={year} label={label} t={t} why={entry.why} pin />
              ))}
              <div className="foot-row">
                <span>{t.pickCount(count(ranked.length))}</span>
                <span className="phead-actions">
                  <Link className="btn" href={listHref(lang, year, { sort: "match" })}>{t.pickAll}</Link>
                  <Link className="btn btn-primary" href={sectionHref(lang, year, "agenda")}>{t.makeAgenda}</Link>
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
