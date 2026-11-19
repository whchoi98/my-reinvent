"use client";

import Link from "next/link";
import { type ReactNode, useMemo, useState } from "react";

import { DataState } from "@/components/data-state";
import { PinButton } from "@/components/pin-button";
import { PrefsForm } from "@/components/prefs-form";
import { SessionRow } from "@/components/session-row";
import type { Agenda, AgendaDay } from "@/lib/agenda";
import { useLoad } from "@/lib/data";
import { monthDay, weekday } from "@/lib/format";
import { toIcs } from "@/lib/ics";
import { type Labels, makeLabels } from "@/lib/labels";
import { listHref } from "@/lib/links";
import { sectionHref, sessionHref } from "@/lib/nav";
import { type Why, rank } from "@/lib/recommend";
import { EVENTS, type Lang, type Year, indexUrl } from "@/lib/site";
import { type Text, text } from "@/lib/text";
import type { IndexFile, IndexSession } from "@/lib/types";
import { useAgenda } from "@/lib/use-agenda";
import { useFill, usePins, usePrefs } from "@/lib/use-stored";

import { agendaEvents } from "./agenda-events";

/** Recommended videos the watch list adds when filling is on. */
const WATCH_PICKS = 20;

/** The route of one day on the venue map, which only 2026 has. */
function routeHref(lang: Lang, year: Year, date: string): string | null {
  return year === 2026 ? `${sectionHref(lang, year, "map")}?view=route&day=${date}` : null;
}

/**
 * The visitor's agenda: a day-by-day plan in a year with a schedule, a watch list otherwise. Pins and
 * preferences live in this browser, so the server and the first client render show only the frame.
 */
export function AgendaView({ lang, year }: { lang: Lang; year: Year }) {
  return EVENTS[year].hasSchedule ? <PlanPage lang={lang} year={year} /> : <WatchPage lang={lang} year={year} />;
}

function PlanPage({ lang, year }: { lang: Lang; year: Year }) {
  const t = text(lang);
  const { state, retry } = useLoad<IndexFile>(indexUrl(year, lang));
  const index = state.status === "ready" ? state.data : null;
  const [fill, setFill] = useFill();
  const label = useMemo(() => (index ? makeLabels(index.facets) : null), [index]);
  const agenda = useAgenda(index, year);
  const planned = agenda !== null && agenda.days.length > 0;

  const download = () => {
    if (!agenda || !label) return;
    const events = agendaEvents(agenda, { lang, year, origin: window.location.origin, label });
    const body = toIcs(events, { utcOffsetMinutes: EVENTS[year].utcOffsetMinutes, now: new Date(), name: `re:Invent ${year}` });
    saveFile(new Blob([body], { type: "text/calendar;charset=utf-8" }), `reinvent-${year}.ics`);
  };

  return (
    <Frame title={t.agendaTitle} lead={t.agendaLead} actions={(
      <>
        <FillCheck fill={fill} setFill={setFill} label={t.fillLabel} />
        <button type="button" className="btn btn-primary" disabled={!planned} onClick={download}>{t.exportIcs}</button>
      </>
    )}>
      <DataState state={state} retry={retry} lang={lang}>
        {(loaded) => {
          const empty = agenda === null || (agenda.days.length === 0 && agenda.conflicts.length === 0);
          return (
            <>
              <PrefsBox index={loaded} lang={lang} t={t} empty={empty} />
              {empty || !label
                ? <Empty title={t.agendaEmptyTitle} body={t.agendaEmptyBody} lang={lang} year={year} t={t} />
                : <Plan agenda={agenda} lang={lang} year={year} label={label} t={t} />}
            </>
          );
        }}
      </DataState>
    </Frame>
  );
}

function WatchPage({ lang, year }: { lang: Lang; year: Year }) {
  const t = text(lang);
  const { state, retry } = useLoad<IndexFile>(indexUrl(year, lang));
  const index = state.status === "ready" ? state.data : null;
  const { pins } = usePins(year);
  const [prefs] = usePrefs();
  const [fill, setFill] = useFill();
  const label = useMemo(() => (index ? makeLabels(index.facets) : null), [index]);
  // Saved videos in the order of the list, then the best recommendations that are not saved yet.
  const entries = useMemo(() => {
    if (!index) return [];
    const mine: { session: IndexSession; why?: Why[] }[] = index.sessions.filter((session) => pins.has(session.key)).map((session) => ({ session }));
    const picks = fill ? rank(index.sessions, prefs).slice(0, WATCH_PICKS).filter((entry) => !pins.has(entry.session.key)) : [];
    return [...mine, ...picks.map(({ session, why }) => ({ session, why }))];
  }, [index, pins, prefs, fill]);
  const minutes = Math.round(entries.reduce((sum, { session }) => sum + (session.video?.durationSec ?? 0), 0) / 60);
  const lead = entries.length > 0 ? `${t.watchLead} ${t.watchTotal(entries.length, Math.floor(minutes / 60), minutes % 60)}` : t.watchLead;

  return (
    <Frame title={t.watchTitle} lead={lead} actions={<FillCheck fill={fill} setFill={setFill} label={t.watchFillLabel} />}>
      <DataState state={state} retry={retry} lang={lang}>
        {(loaded) => (
          <>
            <PrefsBox index={loaded} lang={lang} t={t} empty={entries.length === 0} />
            {entries.length === 0 || !label
              ? <Empty title={t.watchEmptyTitle} body={t.watchEmptyBody} lang={lang} year={year} t={t} />
              : (
                // .aday gives the list the same space under the preferences box as a day of the plan.
                <section className="aday" aria-labelledby="agenda-h">
                  <h2 className="sr">{t.watchItems}</h2>
                  <div className="panel results">
                    {entries.map(({ session, why }) => (
                      <SessionRow key={session.key} session={session} lang={lang} year={year} label={label} t={t} why={why} showOneLine pin />
                    ))}
                  </div>
                </section>
              )}
          </>
        )}
      </DataState>
    </Frame>
  );
}

function Frame({ title, lead, actions, children }: { title: string; lead: string; actions: ReactNode; children: ReactNode }) {
  return (
    <main id="main">
      <div className="wrap">
        <div className="phead">
          <div>
            <h1 id="agenda-h">{title}</h1>
            <p>{lead}</p>
          </div>
          <div className="phead-actions">{actions}</div>
        </div>
        {children}
      </div>
    </main>
  );
}

function FillCheck({ fill, setFill, label }: { fill: boolean; setFill: (next: boolean) => void; label: string }) {
  return (
    <label className="check">
      <input type="checkbox" checked={fill} onChange={(event) => setFill(event.target.checked)} /> {label}
    </label>
  );
}

/**
 * Open when it first shows on an empty plan, closed otherwise. Only the visitor opens or closes it after
 * that, so the first preference, which fills the plan, does not close the box under the visitor's hands.
 */
function PrefsBox({ index, lang, t, empty }: { index: IndexFile; lang: Lang; t: Text; empty: boolean }) {
  const [open, setOpen] = useState(() => empty);
  return (
    <details className="panel prefs-box" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t.prefsTitle}</summary>
      <PrefsForm index={index} lang={lang} />
    </details>
  );
}

function Empty({ title, body, lang, year, t }: { title: string; body: string; lang: Lang; year: Year; t: Text }) {
  return (
    <div className="panel state">
      <div className="empty"><b>{title}</b>{body}</div>
      <Link className="btn btn-primary" href={listHref(lang, year)}>{t.findSessions}</Link>
    </div>
  );
}

/** The days of a plan, then the saved sessions that found no free slot. */
function Plan({ agenda, lang, year, label, t }: { agenda: Agenda; lang: Lang; year: Year; label: Labels; t: Text }) {
  return (
    <>
      {agenda.days.map((day) => <Day key={day.date} day={day} lang={lang} year={year} label={label} t={t} />)}
      {agenda.conflicts.length > 0 && (
        <section className="aday" aria-labelledby="conflicts-h">
          <h2 id="conflicts-h">{t.conflictTitle}</h2>
          <p className="meta">{t.conflictBody}</p>
          <div className="panel results">
            {agenda.conflicts.map((session) => (
              <SessionRow key={session.key} session={session} lang={lang} year={year} label={label} t={t} pin />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Day({ day, lang, year, label, t }: { day: AgendaDay; lang: Lang; year: Year; label: Labels; t: Text }) {
  const venue = (id: string | null) => (id ? label("venue", id) : "");
  const id = `day-${day.date}`;
  const route = routeHref(lang, year, day.date);
  return (
    <section className="aday" aria-labelledby={id}>
      <h2 id={id}>
        <span className="mono">{monthDay(day.date)}</span> {weekday(day.date, lang)} <small>{t.dayCount(day.items.length)}</small>
      </h2>
      {route && <p className="aroute"><Link prefetch={false} href={route}>{t.routeOnMap}</Link></p>}
      <ol className="panel alist">
        {day.items.map(({ session, slot, pinned, travelMin }, i) => (
          <li key={session.key}>
            {travelMin > 0 && <p className="travel">{t.travelNote(travelMin, venue(day.items[i - 1].slot.venue), venue(slot.venue))}</p>}
            <div className="aitem">
              <time dateTime={`${slot.date}T${slot.start}`}>{`${slot.start} – ${slot.end}`}</time>
              <div>
                <h3><Link prefetch={false} href={sessionHref(lang, year, session.key)}>{session.title}</Link></h3>
                <p className="tagline">
                  <span className={pinned ? "badge mine" : "badge"}>{pinned ? t.badgeMine : t.badgePick}</span>
                  {session.code && <span className="mono">{session.code}</span>}
                  {session.code && slot.venue && " · "}
                  {venue(slot.venue)}
                </p>
              </div>
              <PinButton year={year} sessionKey={session.key} title={session.title} t={t} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Hands a file to the browser through a temporary link. */
function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
