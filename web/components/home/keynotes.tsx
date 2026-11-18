"use client";

import { SessionRow } from "@/components/session-row";
import type { Labels } from "@/lib/labels";
import type { Lang, Year } from "@/lib/site";
import { text } from "@/lib/text";
import type { IndexFile } from "@/lib/types";

/** The keynote videos of a past year, longest first. */
export function Keynotes({ index, lang, year, label }: { index: IndexFile; lang: Lang; year: Year; label: Labels }) {
  const t = text(lang);
  const keynotes = index.sessions
    .filter((session) => session.type === "keynote")
    .sort((a, b) => (b.video?.durationSec ?? 0) - (a.video?.durationSec ?? 0));
  return (
    <section className="section" aria-labelledby="kn-h">
      <div className="section-head">
        <h2 id="kn-h">{t.keynotesTitle}</h2>
        <p>{t.keynotesSub}</p>
      </div>
      <div className="panel results">
        {keynotes.map((session) => <SessionRow key={session.key} session={session} lang={lang} year={year} label={label} t={t} />)}
      </div>
    </section>
  );
}
