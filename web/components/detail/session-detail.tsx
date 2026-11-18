"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";

import { DataState } from "@/components/data-state";
import { LevelTicks } from "@/components/level-ticks";
import { PinButton } from "@/components/pin-button";
import { useLoad } from "@/lib/data";
import { shortDate } from "@/lib/format";
import { type Labels, makeLabels } from "@/lib/labels";
import { listHref } from "@/lib/links";
import { type Lang, type Year, indexUrl, sessionUrl } from "@/lib/site";
import { type Text, text } from "@/lib/text";
import type { IndexFile, SessionDetail } from "@/lib/types";

import { Rail } from "./rail";
import { SummaryTabs } from "./summary-tabs";
import { VideoBox } from "./video-box";

const RAW: Labels = (_facet, id) => String(id);

/** One session: the video or the schedule, the summary tabs and the side panels. */
export function SessionDetailView({ lang, year, sessionKey }: { lang: Lang; year: Year; sessionKey: string }) {
  const t = text(lang);
  const detail = useLoad<SessionDetail>(sessionUrl(year, sessionKey));
  const list = useLoad<IndexFile>(indexUrl(year, lang));
  const index = list.state.status === "ready" ? list.state.data : null;
  // Until the list arrives, tag values show their identifiers.
  const label = useMemo(() => (index ? makeLabels(index.facets) : RAW), [index]);
  return (
    <main>
      <div className="wrap">
        {detail.state.status === "missing" ? (
          <div className="panel state">
            <p><b>{t.missingTitle}</b></p>
            <p>{t.missingBody}</p>
            <Link className="btn" href={listHref(lang, year)}>{t.backToList}</Link>
          </div>
        ) : (
          <DataState state={detail.state} retry={detail.retry} lang={lang}>
            {/* A new key starts with the poster and the first tab again. */}
            {(session) => <Detail key={session.key} session={session} index={index} lang={lang} year={year} label={label} t={t} />}
          </DataState>
        )}
      </div>
    </main>
  );
}

type Props = { session: SessionDetail; index: IndexFile | null; lang: Lang; year: Year; label: Labels; t: Text };

function Detail({ session, index, lang, year, label, t }: Props) {
  // `at` is where the video plays from (null: the poster); `n` counts presses so each one reloads the frame.
  const [play, setPlay] = useState<{ at: number; n: number } | null>(null);
  const title = session.title[lang];
  const typeName = session.type ? label("type", session.type) : "";
  const code = session.code || typeName.toUpperCase() || session.key.slice(5);
  const { video } = session;

  const seek = useCallback((sec: number) => {
    setPlay((current) => ({ at: sec, n: (current?.n ?? 0) + 1 }));
    document.getElementById("video")?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <>
      {/* React puts this title ahead of the one from the metadata, which later writes to its own element
          and would undo a plain `document.title` assignment. */}
      <title>{`${title} | ${t.title}`}</title>
      <p className="crumb"><Link href={listHref(lang, year)}>{t.crumbSessions(String(year))}</Link> / <span className="mono">{code}</span></p>
      <div className="dhead">
        <div>
          <div className="ids">
            <span className="code">{code}</span>
            {session.level !== null && <LevelTicks level={session.level} t={t} />}
            {session.code && typeName && <span>{typeName}</span>}
          </div>
          <h1>{title}</h1>
          {session.oneLine?.[lang] && <p className="lead">{session.oneLine[lang]}</p>}
        </div>
        <div className="dhead-actions">
          {video && <a href={video.url} target="_blank" rel="noopener noreferrer">{t.watch}</a>}
          {session.download && <a className="btn" href={session.download} download>{t.download}</a>}
          <PinButton year={year} sessionKey={session.key} title={title} t={t} />
        </div>
      </div>
      <div className="dgrid">
        <div className="dmain">
          {video ? (
            <>
              <VideoBox video={video} title={title} playAt={play?.at ?? null} playKey={play?.n ?? 0} onPlay={seek} t={t} />
              <p className="video-note">{t.playNote}</p>
            </>
          ) : (
            <Schedule session={session} lang={lang} label={label} t={t} />
          )}
          <div id="tab-area">
            <SummaryTabs session={session} lang={lang} t={t} onSeek={video ? seek : undefined} />
          </div>
          {(session.summary?.[lang] || session.detail?.[lang]) && (
            <p className="ai-note">{session.source.transcript ? t.aiNote : t.aiNoteAbstract}</p>
          )}
        </div>
        <Rail session={session} index={index} lang={lang} year={year} label={label} t={t} onSeek={seek} />
      </div>
    </>
  );
}

function Schedule({ session, lang, label, t }: Pick<Props, "session" | "lang" | "label" | "t">) {
  if (session.times.length === 0) return <p className="meta">{t.noSchedule}</p>;
  return (
    <>
      <section className="panel">
        <h2 className="sr">{t.schedule}</h2>
        <ul className="slots">
          {session.times.map((slot, i) => (
            <li key={i}>
              {/* No-break spaces and a word joiner after the dash keep the time range on one line,
                  so a narrow column breaks after the date. */}
              <time dateTime={`${slot.date}T${slot.start}`}>{`${shortDate(slot.date, lang)} ${slot.start}\u00a0–\u2060\u00a0${slot.end}`}</time>
              <div>
                {slot.venue ? label("venue", slot.venue) : null}
                {slot.room && <small>{slot.room}</small>}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <p className="video-note">{t.localTime}</p>
    </>
  );
}
