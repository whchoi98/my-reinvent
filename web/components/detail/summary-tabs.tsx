"use client";

import { type KeyboardEvent, useRef, useState } from "react";

import type { Lang } from "@/lib/site";
import type { Text } from "@/lib/text";
import type { SessionDetail } from "@/lib/types";

import { Markdown } from "./markdown";

type Tab = "summary" | "detail";
const TABS: Tab[] = ["summary", "detail"];

type Props = { session: SessionDetail; lang: Lang; t: Text; onSeek?: (sec: number) => void };

/** "Short summary" and "Full write-up". Only the chosen tab is in the tab order; the arrow keys move between them. */
export function SummaryTabs({ session, lang, t, onSeek }: Props) {
  const [tab, setTab] = useState<Tab>("summary");
  const buttons = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const name: Record<Tab, string> = { summary: t.tabSummary, detail: t.tabDetail };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next: Tab = tab === "summary" ? "detail" : "summary";
    setTab(next);
    buttons.current[next]?.focus();
  };

  return (
    <>
      <div className="tabs" role="tablist" aria-label={`${t.tabSummary}, ${t.tabDetail}`}>
        {TABS.map((id) => (
          <button
            key={id}
            ref={(button) => { buttons.current[id] = button; }}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls="tabpanel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={onKeyDown}
          >
            {name[id]}
          </button>
        ))}
      </div>
      <div className="tabpanel" id="tabpanel" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0}>
        {tab === "summary"
          ? <SummaryPanel session={session} lang={lang} t={t} />
          : <DetailPanel session={session} lang={lang} t={t} onSeek={onSeek} />}
      </div>
    </>
  );
}

function SummaryPanel({ session, lang, t }: Props) {
  const summary = session.summary?.[lang];
  if (!summary) {
    return (
      <>
        {lang === "ko" && <p className="meta">{t.abstractOnly}</p>}
        <p className="abstract">{session.abstract[lang] || session.abstract.en}</p>
      </>
    );
  }
  return (
    <>
      <p className="abstract">{summary.text}</p>
      {summary.points.length > 0 && (
        <>
          {/* The page's h1 is the session title, so the headings in the panel start at h2. */}
          <h2 className="sr">{t.points}</h2>
          <ul className="points">{summary.points.map((point, i) => <li key={i}>{point}</li>)}</ul>
        </>
      )}
      {lang === "ko" && (
        <>
          <h2 className="subhead">{t.abstractTitle}</h2>
          <p className="abstract">{session.abstract.en}</p>
        </>
      )}
    </>
  );
}

function DetailPanel({ session, lang, t, onSeek }: Props) {
  const detail = session.detail?.[lang];
  if (detail) return <Markdown source={detail} onSeek={onSeek} />;
  return <p className="meta">{session.video ? t.detailLater2025 : t.detailLater2026}</p>;
}
