"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";

import { type Counted, byCount } from "@/lib/data";
import { compareText, facetValues } from "@/lib/filters";
import { type Phase, count, dateParts, eventPhase, monthDay, monthName, pad, todayIso, weekday } from "@/lib/format";
import { listHref } from "@/lib/links";
import { sectionHref } from "@/lib/nav";
import { EVENTS, type EventInfo, type Lang, type Year } from "@/lib/site";
import { type Text, text } from "@/lib/text";
import type { IndexFile } from "@/lib/types";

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

type Day = { date: string; count: number; keynotes: { key: string; title: string; start: string; end: string }[] };

type Facts = {
  sessions: number; newLaunches: number; videos: number; hours: number;
  days: Day[]; dayMax: number; sunday: string; sundayCount: number;
  types: Counted[]; interests: Counted[]; topics: Counted[];
  keynotes: number; segments: number; workshop: string;
};

/** Everything the hero shows that comes from the index. */
function heroFacts(index: IndexFile, event: EventInfo): Facts {
  const { sessions, facets } = index;
  const perDay = new Map<string, number>();
  for (const session of sessions) {
    for (const day of facetValues(session, "day")) perDay.set(day, (perDay.get(day) ?? 0) + 1);
  }
  const keynotes = sessions.filter((session) => session.type === "keynote");
  const days = dayList(event.start, event.end).map((date) => ({
    date,
    count: perDay.get(date) ?? 0,
    keynotes: keynotes
      .flatMap((session) => session.times.filter((slot) => slot.date === date)
        .map((slot) => ({ key: session.key, title: session.title, start: slot.start, end: slot.end })))
      .sort((a, b) => compareText(a.start, b.start)),
  }));
  const sunday = addDays(event.start, -1);
  const videos = sessions.filter((session) => session.video);
  return {
    sessions: sessions.length,
    newLaunches: sessions.filter((session) => session.newLaunch).length,
    videos: videos.length,
    hours: Math.round(videos.reduce((sum, session) => sum + (session.video?.durationSec ?? 0), 0) / 3600),
    days,
    dayMax: Math.max(0, ...days.map((day) => day.count)),
    sunday,
    sundayCount: perDay.get(sunday) ?? 0,
    types: byCount(videos, facets.type, "type").slice(0, 5),
    interests: byCount(sessions, facets.interest, "interest").slice(0, 2),
    topics: byCount(sessions, facets.topic, "topic").slice(0, 4),
    keynotes: keynotes.length,
    segments: sessions.filter((session) => session.type === "keynote-customer-segment").length,
    workshop: facets.type.find((option) => option.id === "workshop")?.label ?? "workshop",
  };
}

type Quick = { href: string; name: string };

/** The navy band: dates, the heading, search, common filters and the week (2026) or the video types (2025). */
export function Hero({ lang, year, index }: { lang: Lang; year: Year; index: IndexFile | null }) {
  const t = text(lang);
  const event = EVENTS[year];
  const scheduled = event.hasSchedule;
  const searchId = useId();
  const facts = useMemo(() => (index ? heroFacts(index, event) : null), [index, event]);

  // Today depends on the visitor's clock, so it is worked out after mount and the server HTML stays the same.
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => setToday(todayIso()), []);
  const phase = today ? eventPhase(today, event) : null;

  const range = `${dateParts(event.start).y}.${monthDay(event.start)} – ${monthDay(event.end)}`;
  const level300: Quick = { href: listHref(lang, year, { facets: { level: ["300"] } }), name: t.qLevel };
  const quick: Quick[] = !facts ? [] : scheduled ? [
    ...facts.interests.map((option) => ({ href: listHref(lang, year, { facets: { interest: [option.id] } }), name: option.label })),
    level300,
    { href: listHref(lang, year, { facets: { type: ["workshop"] } }), name: facts.workshop },
    { href: listHref(lang, year, { newOnly: true }), name: t.qNew(facts.newLaunches) },
  ] : [
    ...facts.topics.map((option) => ({ href: listHref(lang, year, { facets: { topic: [option.id] } }), name: option.label })),
    level300,
  ];

  return (
    <section className="hero">
      <div className="wrap">
        <p className="eyebrow">
          LAS VEGAS · {range}
          {phase && (scheduled ? <> · <b>{phaseText(phase, t)}</b></> : ` · ${phaseText(phase, t)}`)}
        </p>
        <h1>{scheduled ? t.h1_2026 : t.h1_2025}</h1>
        <p className="lead">{!facts ? "" : scheduled ? t.lead_2026(count(facts.sessions)) : t.lead_2025(count(facts.videos), facts.hours)}</p>
        <form className="search" role="search" action={sectionHref(lang, year, "sessions")}>
          <label className="sr" htmlFor={searchId}>{t.searchLabel}</label>
          <input id={searchId} name="q" type="search" placeholder={t.searchPh} autoComplete="off" />
          <button className="btn btn-primary" type="submit">{t.searchBtn}</button>
        </form>
        {facts && (
          <>
            <ul className="quick" aria-label={t.quick}>
              {quick.map((item) => <li key={item.href}><Link href={item.href}>{item.name}</Link></li>)}
            </ul>
            <div className="week">
              {scheduled
                ? facts.days.map((day) => (
                  <Link key={day.date} className={day.date === today ? "day today" : "day"} href={listHref(lang, year, { facets: { day: [day.date] } })}>
                    <div className="day-head">
                      <span className="day-num">{pad(dateParts(day.date).d)}</span>
                      <span className="day-name">{`${weekday(day.date, lang)} · ${monthName(dateParts(day.date).m, lang)}`}</span>
                    </div>
                    <div className="day-count"><b>{count(day.count)}</b> {t.sessions}</div>
                    <div className="meter"><i style={{ width: percent(day.count, facts.dayMax) }} /></div>
                    <ul className="kn">
                      {day.keynotes.length ? day.keynotes.map((keynote) => (
                        <li key={`${keynote.key}-${keynote.start}`}><time>{`${keynote.start} – ${keynote.end}`}</time>{keynote.title}</li>
                      )) : <li className="none">{t.noKeynote}</li>}
                    </ul>
                  </Link>
                ))
                : facts.types.map((type) => (
                  <Link key={type.id} className="day" href={listHref(lang, year, { facets: { type: [type.id] } })}>
                    <div className="day-head">
                      <span className="day-num">{count(type.count)}</span>
                      <span className="day-name">{type.label}</span>
                    </div>
                    <div className="day-count">{t.videos}</div>
                    <div className="meter"><i style={{ width: percent(type.count, facts.types[0]?.count ?? 0, 3) }} /></div>
                  </Link>
                ))}
            </div>
            <p className="week-note">
              {scheduled ? (
                <>
                  {t.weekNote(facts.sundayCount)}{" "}
                  <Link href={listHref(lang, year, { facets: { day: [facts.sunday] } })}>{t.weekNoteLink}</Link>
                </>
              ) : (
                <>
                  {t.weekNote2025(facts.keynotes)}
                  {facts.segments > 0 && (
                    <>
                      {" "}
                      <Link href={listHref(lang, year, { facets: { type: ["keynote-customer-segment"] } })}>{t.weekNote2025Link(facts.segments)}</Link>
                    </>
                  )}
                </>
              )}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
