"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";

import { byCount } from "@/lib/data";
import { facetValues } from "@/lib/filters";
import { type Phase, count, dateParts, eventPhase, monthDay, monthName, pad, todayIso, weekday } from "@/lib/format";
import { makeLabels } from "@/lib/labels";
import { sectionHref } from "@/lib/nav";
import { EVENTS, type Lang, type Year } from "@/lib/site";
import { type Text, text } from "@/lib/text";
import type { IndexFile, IndexSession } from "@/lib/types";

const DAY_MS = 86_400_000;

/** The ISO date `offset` days after `iso`. */
function addDays(iso: string, offset: number): string {
  const { y, m, d } = dateParts(iso);
  return new Date(Date.UTC(y, m - 1, d) + offset * DAY_MS).toISOString().slice(0, 10);
}

function dayList(start: string, end: string): string[] {
  const days: string[] = [];
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

function phaseText(phase: Phase, t: Text): string {
  if (phase.phase === "before") return t.dBefore(phase.days);
  if (phase.phase === "during") return t.dDuring(phase.day);
  return t.dAfter;
}

const percent = (value: number, max: number, floor = 0) => `${Math.max(floor, Math.round((value / (max || 1)) * 100))}%`;

type Quick = { href: string; name: string };

/** The navy band: dates, the heading, search, common filters and the week (2026) or the video types (2025). */
export function Hero({ lang, year, index }: { lang: Lang; year: Year; index: IndexFile | null }) {
  const t = text(lang);
  const event = EVENTS[year];
  const scheduled = event.hasSchedule;
  const sessionsHref = sectionHref(lang, year, "sessions");
  const searchId = useId();

  // Today depends on the visitor's clock, so it is worked out after mount and the server HTML stays the same.
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(todayIso()), []);
  const phase = today ? eventPhase(today, event) : null;

  const range = `${dateParts(event.start).y}.${monthDay(event.start)} – ${monthDay(event.end)}`;
  const sessions = index?.sessions ?? [];

  let lead = "";
  let quick: Quick[] = [];
  if (index) {
    const label = makeLabels(index.facets);
    if (scheduled) {
      lead = t.lead_2026(count(sessions.length));
      quick = [
        ...byCount(sessions, index.facets.interest, "interest").slice(0, 2)
          .map((option) => ({ href: `${sessionsHref}?interest=${encodeURIComponent(option.id)}`, name: option.label })),
        { href: `${sessionsHref}?level=300`, name: t.qLevel },
        { href: `${sessionsHref}?type=workshop`, name: label("type", "workshop") },
        { href: `${sessionsHref}?new=1`, name: t.qNew(sessions.filter((session) => session.newLaunch).length) },
      ];
    } else {
      const videos = sessions.filter((session) => session.video);
      const seconds = videos.reduce((sum, session) => sum + (session.video?.durationSec ?? 0), 0);
      lead = t.lead_2025(count(videos.length), Math.round(seconds / 3600));
      quick = [
        ...byCount(sessions, index.facets.topic, "topic").slice(0, 4)
          .map((option) => ({ href: `${sessionsHref}?topic=${encodeURIComponent(option.id)}`, name: option.label })),
        { href: `${sessionsHref}?level=300`, name: t.qLevel },
      ];
    }
  }

  return (
    <section className="hero">
      <div className="wrap">
        <p className="eyebrow">
          LAS VEGAS · {range}
          {phase && (scheduled ? <> · <b>{phaseText(phase, t)}</b></> : ` · ${phaseText(phase, t)}`)}
        </p>
        <h1>{scheduled ? t.h1_2026 : t.h1_2025}</h1>
        <p className="lead">{lead}</p>
        <form className="search" role="search" action={sessionsHref}>
          <label className="sr" htmlFor={searchId}>{t.searchLabel}</label>
          <input id={searchId} name="q" type="search" placeholder={t.searchPh} autoComplete="off" />
          <button className="btn btn-primary" type="submit">{t.searchBtn}</button>
        </form>
        {index && (
          <>
            <ul className="quick" aria-label={t.quick}>
              {quick.map((item) => <li key={item.href}><Link href={item.href}>{item.name}</Link></li>)}
            </ul>
            {scheduled
              ? <Week lang={lang} year={year} sessions={sessions} today={today} t={t} />
              : <Types sessions={sessions} index={index} sessionsHref={sessionsHref} t={t} />}
            <p className="week-note">
              {scheduled ? <SundayNote sessions={sessions} start={event.start} sessionsHref={sessionsHref} t={t} /> : (
                t.weekNote2025(
                  sessions.filter((session) => session.type === "keynote").length,
                  sessions.filter((session) => session.type === "keynote-customer-segment").length,
                )
              )}
            </p>
          </>
        )}
      </div>
    </section>
  );
}

/** Sessions with a slot on each day. */
function perDay(sessions: IndexSession[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const session of sessions) {
    for (const day of facetValues(session, "day")) counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return counts;
}

function Week({ lang, year, sessions, today, t }: { lang: Lang; year: Year; sessions: IndexSession[]; today: string | null; t: Text }) {
  const days = dayList(EVENTS[year].start, EVENTS[year].end);
  const counts = useMemo(() => perDay(sessions), [sessions]);
  const max = Math.max(...days.map((day) => counts.get(day) ?? 0));
  const keynotes = sessions.filter((session) => session.type === "keynote");
  const sessionsHref = sectionHref(lang, year, "sessions");
  return (
    <div className="week">
      {days.map((day) => {
        const n = counts.get(day) ?? 0;
        const slots = keynotes
          .flatMap((session) => session.times.filter((slot) => slot.date === day).map((slot) => ({ slot, session })))
          .sort((a, b) => a.slot.start.localeCompare(b.slot.start));
        return (
          <Link key={day} className={day === today ? "day today" : "day"} href={`${sessionsHref}?day=${day}`}>
            <div className="day-head">
              <span className="day-num">{pad(dateParts(day).d)}</span>
              <span className="day-name">{`${weekday(day, lang)} · ${monthName(dateParts(day).m, lang)}`}</span>
            </div>
            <div className="day-count"><b>{count(n)}</b> {t.sessions}</div>
            <div className="meter"><i style={{ width: percent(n, max) }} /></div>
            <ul className="kn">
              {slots.length ? slots.map(({ slot, session }) => (
                <li key={`${session.key}-${slot.start}`}><time>{`${slot.start} – ${slot.end}`}</time>{session.title}</li>
              )) : <li className="none">{t.noKeynote}</li>}
            </ul>
          </Link>
        );
      })}
    </div>
  );
}

function Types({ sessions, index, sessionsHref, t }: { sessions: IndexSession[]; index: IndexFile; sessionsHref: string; t: Text }) {
  const videos = useMemo(() => sessions.filter((session) => session.video), [sessions]);
  const top = useMemo(() => byCount(videos, index.facets.type, "type").slice(0, 5), [videos, index.facets.type]);
  const max = top[0]?.count ?? 0;
  return (
    <div className="week">
      {top.map((type) => (
        <Link key={type.id} className="day" href={`${sessionsHref}?type=${encodeURIComponent(type.id)}`}>
          <div className="day-head">
            <span className="day-num">{count(type.count)}</span>
            <span className="day-name">{type.label}</span>
          </div>
          <div className="day-count">{t.videos}</div>
          <div className="meter"><i style={{ width: percent(type.count, max, 3) }} /></div>
        </Link>
      ))}
    </div>
  );
}

function SundayNote({ sessions, start, sessionsHref, t }: { sessions: IndexSession[]; start: string; sessionsHref: string; t: Text }) {
  const sunday = addDays(start, -1);
  const n = sessions.filter((session) => session.times.some((slot) => slot.date === sunday)).length;
  return <>{t.weekNote(n)} <Link href={`${sessionsHref}?day=${sunday}`}>{t.weekNoteLink}</Link></>;
}
