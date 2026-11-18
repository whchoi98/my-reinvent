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
import { YOUTUBE_HOSTS, insidePath, outsideHref } from "@/lib/safe-url";
import { type Lang, type Year, indexUrl, labelsUrl, sessionUrl } from "@/lib/site";
import { type Text, text } from "@/lib/text";
import type { IndexFile, LabelsFile, SessionDetail } from "@/lib/types";

import { Rail } from "./rail";
import { SummaryTabs } from "./summary-tabs";
import { VideoBox } from "./video-box";

/** Until the names arrive, a tag value shows nothing rather than its identifier. */
const UNNAMED: Labels = () => "";

/**
 * One session: the video or the schedule, the summary tabs and the side panels. Tag names come from the
 * small label file; the session list is fetched only when there are related sessions to name.
 */
export function SessionDetailView({ lang, year, sessionKey }: { lang: Lang; year: Year; sessionKey: string }) {
  const t = text(lang);
  const detail = useLoad<SessionDetail>(sessionUrl(year, sessionKey));
  const names = useLoad<LabelsFile>(labelsUrl(year, lang));
  const related = detail.state.status === "ready" && detail.state.data.related.length > 0;
  const list = useLoad<IndexFile>(related ? indexUrl(year, lang) : null);
  const index = list.state.status === "ready" ? list.state.data : null;
  const named = names.state.status === "ready";
  const label = useMemo(() => (names.state.status === "ready" ? makeLabels(names.state.data.facets) : UNNAMED), [names.state]);
  return (
    <main id="main">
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
            {(session) => <Detail key={session.key} session={session} index={index} lang={lang} year={year} label={label} named={named} t={t} />}
          </DataState>
        )}
      </div>
    </main>
  );
}

type Props = { session: SessionDetail; index: IndexFile | null; lang: Lang; year: Year; label: Labels; named: boolean; t: Text };

function Detail({ session, index, lang, year, label, named, t }: Props) {
  // `at` is where the video plays from (null: the poster); `n` counts presses so each one reloads the frame.
  const [play, setPlay] = useState<{ at: number; n: number } | null>(null);
  const title = session.title[lang];
  const typeName = session.type ? label("type", session.type) : "";
  // Without a code the type stands in; while its name is loading, nothing does (not the key).
  const code = session.code || typeName.toUpperCase() || (session.type && !named ? "" : session.key.slice(5));
  const { video } = session;
  const watch = video ? outsideHref(video.url, YOUTUBE_HOSTS) : null;
  const download = session.download ? insidePath(session.download, "/downloads/") : null;

  const seek = useCallback((sec: number) => {
    setPlay((current) => ({ at: sec, n: (current?.n ?? 0) + 1 }));
    document.getElementById("video")?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <>
      {/* React puts this title ahead of the one from the metadata, which later writes to its own element
          and would undo a plain `document.title` assignment. */}
      <title>{`${title} | ${t.title}`}</title>
      <p className="crumb"><Link href={listHref(lang, year)}>{t.crumbSessions(String(year))}</Link>{code && <> / <span className="mono">{code}</span></>}</p>
      <div className="dhead">
        <div>
          <div className="ids">
            {code && <span className="code">{code}</span>}
            {session.level !== null && <LevelTicks level={session.level} t={t} />}
            {session.code && typeName && <span>{typeName}</span>}
          </div>
          <h1>{title}</h1>
          {session.oneLine?.[lang] && <p className="lead">{session.oneLine[lang]}</p>}
        </div>
        <div className="dhead-actions">
          {watch && <a href={watch} target="_blank" rel="noopener noreferrer">{t.watch}</a>}
          {download && <a className="btn" href={download} download>{t.download}</a>}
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
        <Rail session={session} index={index} lang={lang} year={year} label={label} named={named} t={t} onSeek={seek} />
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
              <time dateTime={`${slot.date}T${slot.start}`}>{`${shortDate(slot.date, lang)} ${slot.start} –⁠ ${slot.end}`}</time>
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
