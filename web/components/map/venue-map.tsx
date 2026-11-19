"use client";

import Link from "next/link";
import { type Dispatch, type RefObject, type SetStateAction, useEffect, useMemo, useRef } from "react";

import { DataState } from "@/components/data-state";
import { useLoad } from "@/lib/data";
import { addDays, count, dayList, longMonthDay, weekday } from "@/lib/format";
import { makeLabels } from "@/lib/labels";
import { listHref } from "@/lib/links";
import { sectionHref } from "@/lib/nav";
import { dayRoute } from "@/lib/route";
import { AWS_HOSTS, MAP_HOSTS, outsideHref } from "@/lib/safe-url";
import { EVENTS, type Lang, type Year, indexUrl } from "@/lib/site";
import { type Text, text } from "@/lib/text";
import type { IndexFile, IndexSession } from "@/lib/types";
import { useAgenda } from "@/lib/use-agenda";
import { useQueryState } from "@/lib/use-query-state";
import { type Mode, STATIONS, VENUES, type Venue, mapSearchHref, modeName, travelBetween, venueById } from "@/lib/venues";

import { RouteBadges, RouteEmpty, RouteLegs, RoutePanel, stopNumbers } from "./day-route";
import { StripMap } from "./strip-map";

/** The one year whose venues the map knows. */
const MAP_YEAR: Year = 2026;
/** Sunday, the day before the event, to Friday. */
export const MAP_DAYS = dayList(addDays(EVENTS[MAP_YEAR].start, -1), EVENTS[MAP_YEAR].end);
const OFFICIAL = "https://aws.amazon.com/events/reinvent/know-before-you-go/";
const CREDIT = "© OpenStreetMap contributors";

export type MapView = "venues" | "route";
export type MapQuery = { view: MapView; day: string; venue: string };
const DEFAULTS: MapQuery = { view: "venues", day: "", venue: "" };

/** A day of the event week, a venue of the map and the view; anything else is left at its default. */
export function parseMapQuery(search: string): MapQuery {
  const params = new URLSearchParams(search);
  const day = params.get("day") ?? "";
  const venue = params.get("venue") ?? "";
  return {
    view: params.get("view") === "route" ? "route" : "venues",
    day: MAP_DAYS.includes(day) ? day : "",
    venue: venueById(venue) ? venue : "",
  };
}

/** "?day=…&venue=…&view=route", or "" for the defaults. Venue ids and dates need no encoding. */
export function toMapSearch(query: MapQuery): string {
  const parts: string[] = [];
  if (MAP_DAYS.includes(query.day)) parts.push(`day=${query.day}`);
  if (venueById(query.venue)) parts.push(`venue=${query.venue}`);
  if (query.view === "route") parts.push("view=route");
  return parts.length ? `?${parts.join("&")}` : "";
}

/**
 * A venue pressed on the map of the route view: the venue view with that venue chosen, on the day the route
 * showed (which may be the first day of the agenda rather than a day in the address).
 */
export function venueFromRoute(current: MapQuery, id: string, routeDay: string): MapQuery {
  return { ...current, view: "venues", venue: id, day: routeDay };
}

/** Sessions per venue of the map, on one day or ("") the whole week. A session counts once per venue. */
export function venueCounts(sessions: IndexSession[], day: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const session of sessions) {
    const venues = new Set(session.times.filter((slot) => !day || slot.date === day).map((slot) => slot.venue));
    for (const venue of VENUES) if (venues.has(venue.id)) counts.set(venue.id, (counts.get(venue.id) ?? 0) + 1);
  }
  return counts;
}

/** The order of the ways to travel under the matrix: on foot first, the pairs the table does not list last. */
const MODES: Mode[] = ["walk", "walk-or-shuttle", "monorail", "monorail-walk-or-shuttle", "shuttle", "unknown"];
/** The stations of the monorail, south to north, in words: the drawing alone shows where the line runs. */
const STATION_NAMES = STATIONS.map((station) => station.name);

/** Every pair of venues once, north before south, with its minutes and way to travel. */
const PAIRS = VENUES.flatMap((a, i) => VENUES.slice(i + 1).flatMap((b) => {
  const travel = travelBetween(a.id, b.id);
  return travel ? [{ a, b, ...travel }] : [];
}));

/** The name the session list gives a day (publish.py writes it into the index), or the same kind of name. */
function dayName(iso: string, lang: Lang, index: IndexFile): string {
  const named = index.facets.day.find((option) => option.id === iso)?.label;
  if (named) return named;
  if (lang === "ko") return `${longMonthDay(iso, "ko")} (${weekday(iso, "ko")})`;
  const day = weekday(iso, "en");
  return `${day[0]}${day.slice(1).toLowerCase()}, ${longMonthDay(iso, "en")}`;
}

/**
 * The map of the venues. It exists for 2026 only; the venue, the day and the view live in the address
 * (see useQueryState). The session counts come from the index of the year.
 */
export function VenueMapView({ lang, year }: { lang: Lang; year: Year }) {
  return year === MAP_YEAR ? <MapPage lang={lang} /> : <NoMap lang={lang} />;
}

function NoMap({ lang }: { lang: Lang }) {
  const t = text(lang);
  return (
    <main id="main">
      <div className="wrap">
        <div className="phead"><div><h1>{t.mapTitle}</h1></div></div>
        <div className="panel state">
          <p>{t.mapOnline2025}</p>
          <Link className="btn" href={sectionHref(lang, MAP_YEAR, "map")}>{t.mapTo2026}</Link>
        </div>
      </div>
    </main>
  );
}

function MapPage({ lang }: { lang: Lang }) {
  const t = text(lang);
  const { state, retry } = useLoad<IndexFile>(indexUrl(MAP_YEAR, lang));
  const [query, setQuery] = useQueryState<MapQuery>(parseMapQuery, toMapSearch, DEFAULTS);
  const official = outsideHref(OFFICIAL, AWS_HOSTS);
  const setView = (view: MapView) => setQuery((current) => ({ ...current, view }));
  return (
    <main id="main">
      <div className="wrap">
        <div className="phead">
          <div>
            <h1>{t.mapTitle}</h1>
            <p>
              {t.mapLead}
              {official && <> <a href={official} target="_blank" rel="noopener noreferrer">{t.mapOfficial}</a></>}
            </p>
          </div>
          <div className="phead-actions">
            <div className="seg-page" role="group" aria-label={t.viewLabel}>
              <button type="button" aria-pressed={query.view === "venues"} onClick={() => setView("venues")}>{t.mapViewVenues}</button>
              <button type="button" aria-pressed={query.view === "route"} onClick={() => setView("route")}>{t.mapViewRoute}</button>
            </div>
          </div>
        </div>
        <DataState state={state} retry={retry} lang={lang}>
          {(index) => <MapBody index={index} query={query} onChange={setQuery} lang={lang} />}
        </DataState>
      </div>
    </main>
  );
}

type BodyProps = { index: IndexFile; query: MapQuery; onChange: Dispatch<SetStateAction<MapQuery>>; lang: Lang };

/** Where the keyboard focus goes after a choice in the side column, whose control goes away with it. */
const TO_PANEL = "panel";

/**
 * The day chips, the map beside the venue list or the chosen venue, and the matrix of travel times. In the
 * route view the map draws the route of one day of the visitor's agenda and the side lists it in words.
 */
export function MapBody({ index, query, onChange, lang }: BodyProps) {
  const t = text(lang);
  const routeView = query.view === "route";
  const counts = useMemo(() => venueCounts(index.sessions, query.day), [index.sessions, query.day]);
  // The same agenda as the agenda page; computed only for the route view.
  const agenda = useAgenda(routeView ? index : null, MAP_YEAR);
  const label = useMemo(() => makeLabels(index.facets), [index.facets]);
  // Without a chosen day, the first day of the agenda.
  const routeDay = query.day || (agenda?.days[0]?.date ?? "");
  const route = useMemo(() => {
    const day = agenda?.days.find((candidate) => candidate.date === routeDay);
    return day ? dayRoute(day) : null;
  }, [agenda, routeDay]);
  const stops = useMemo(() => (route ? stopNumbers(route) : new Map<string, number[]>()), [route]);
  const venue = venueById(query.venue);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === TO_PANEL) heading.current?.focus();
    else if (target) list.current?.querySelector<HTMLButtonElement>(`[data-venue="${target}"]`)?.focus();
  }, [query.venue, query.view]);

  const setDay = (day: string) => onChange((current) => ({ ...current, day }));
  // On the map a venue is a toggle: pressing the chosen one again clears the choice.
  const toggle = (id: string) => onChange((current) => ({ ...current, venue: current.venue === id ? "" : id }));
  const pick = (id: string) => {
    focusNext.current = TO_PANEL;
    onChange((current) => ({ ...current, venue: id }));
  };
  const clear = () => {
    focusNext.current = query.venue;
    onChange((current) => ({ ...current, venue: "" }));
  };
  const open = (id: string) => {
    focusNext.current = TO_PANEL;
    onChange((current) => venueFromRoute(current, id, routeDay));
  };
  const chosenDay = routeView ? routeDay : query.day;

  return (
    <>
      <div className="chips mdays" role="group" aria-label={t.facetDay}>
        {/* A route is drawn for one day, so the route view has no chip for the whole week. */}
        {!routeView && <button type="button" className="chip" aria-pressed={query.day === ""} onClick={() => setDay("")}>{t.mapAllDays}</button>}
        {MAP_DAYS.map((day) => (
          <button key={day} type="button" className="chip" aria-pressed={chosenDay === day} onClick={() => setDay(day)}>{dayName(day, lang, index)}</button>
        ))}
      </div>
      <div className="mgrid">
        <figure className="mfig">
          <div className="panel mbox">
            {routeView
              ? (
                <StripMap lang={lang} selected={null} stops={stops} onSelect={open} underlay={route && <RouteLegs route={route} t={t} />}>
                  {route && <RouteBadges route={route} />}
                </StripMap>
              )
              : <StripMap lang={lang} selected={venue?.id ?? null} counts={counts} onSelect={toggle} />}
          </div>
          <figcaption>{t.mapNote} {t.mapMonorail(STATION_NAMES)} <span lang="en">{CREDIT}</span></figcaption>
        </figure>
        <div className="mside">
          {routeView
            ? (!agenda || agenda.days.length === 0
              ? <RouteEmpty lang={lang} t={t} />
              : <RoutePanel route={route} conflicts={agenda.conflicts.length} dayLabel={dayName(routeDay, lang, index)} label={label} lang={lang} t={t} />)
            : venue
              ? <VenuePanel venue={venue} n={counts.get(venue.id) ?? 0} day={query.day} dayLabel={query.day ? dayName(query.day, lang, index) : null}
                lang={lang} t={t} heading={heading} onClear={clear} />
              : <VenueList counts={counts} t={t} list={list} onPick={pick} />}
        </div>
      </div>
      <Matrix t={t} />
    </>
  );
}

/** "–" on the screen and a word for assistive technology. */
function None({ word }: { word: string }) {
  return <><span aria-hidden="true">–</span><span className="sr">{word}</span></>;
}

function VenueList({ counts, t, list, onPick }: { counts: Map<string, number>; t: Text; list: RefObject<HTMLUListElement | null>; onPick: (id: string) => void }) {
  return (
    <section className="panel mlist" aria-labelledby="mlist-h">
      <h2 id="mlist-h">{t.mapListTitle}</h2>
      <p className="meta">{t.mapListHint}</p>
      <ul ref={list} className="vlist">
        {VENUES.map((venue) => (
          <li key={venue.id}>
            <button type="button" className="vrow" data-venue={venue.id} onClick={() => onPick(venue.id)}>
              <span className="vname">{venue.name}</span>
              <span className="vcount">{t.mapSessions(count(counts.get(venue.id) ?? 0))}</span>
              <span className="vstation">{t.mapNearStation} {venue.station ?? <None word={t.mapNoStation} />}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

type PanelProps = {
  venue: Venue; n: number; day: string; dayLabel: string | null; lang: Lang; t: Text;
  heading: RefObject<HTMLHeadingElement | null>; onClear: () => void;
};

function VenuePanel({ venue, n, day, dayLabel, lang, t, heading, onClear }: PanelProps) {
  const google = outsideHref(mapSearchHref(venue), MAP_HOSTS);
  const sessions = listHref(lang, MAP_YEAR, { facets: day ? { venue: [venue.id], day: [day] } : { venue: [venue.id] } });
  // Shortest first; equal times keep the north-to-south order of the venues.
  const rows = VENUES.flatMap((other, order) => {
    const travel = travelBetween(venue.id, other.id);
    return travel ? [{ other, order, ...travel }] : [];
  }).sort((a, b) => a.minutes - b.minutes || a.order - b.order);
  return (
    <section className="panel mvenue" aria-labelledby="mvenue-h">
      <button type="button" className="mback" onClick={onClear}>{t.mapShowAll}</button>
      <h2 id="mvenue-h" ref={heading} tabIndex={-1}>{venue.name}</h2>
      <p className="meta">{t.mapVenueCount(count(n), dayLabel)}</p>
      <p className="meta">{t.mapNearStation} {venue.station ?? <None word={t.mapNoStation} />}</p>
      <div className="mlinks">
        <Link className="btn" href={sessions}>{t.mapVenueSessions}</Link>
        {google && <a className="btn" href={google} target="_blank" rel="noopener noreferrer">{t.mapOpenGoogle}</a>}
      </div>
      <table className="mtable">
        <caption>{t.mapTravelFrom(venue.name)}</caption>
        <thead>
          <tr><th scope="col">{t.mapColTo}</th><th scope="col">{t.mapColTime}</th><th scope="col">{t.mapColMode}</th></tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.other.id}><th scope="row">{row.other.name}</th><td>{t.mapMinutes(row.minutes)}</td><td>{modeName(row.mode, t)}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Every pair of venues in minutes, then the way to travel for each pair (with the stations of the monorail). */
function Matrix({ t }: { t: Text }) {
  const stations = (mode: Mode, a: Venue, b: Venue) =>
    (mode === "monorail" || mode === "monorail-walk-or-shuttle") && a.station && b.station ? ` (${t.mapStations(a.station, b.station)})` : "";
  return (
    <section className="mmatrix">
      <h2 id="mmatrix-h">{t.mapMatrixTitle}</h2>
      <p className="meta">{t.mapMatrixNote}</p>
      {/*
        It scrolls sideways on a narrow screen; the focus stop lets the keyboard scroll it too. The name is the
        table's alone, so it is not read three times; without a name the box is no region.
      */}
      <div className="panel mwrap" tabIndex={0}>
        <table className="mtable matrix" aria-labelledby="mmatrix-h">
          <thead>
            <tr>
              {/* The corner heads the column of row names; its name is for assistive technology. */}
              <th scope="col"><span className="sr">{t.mapColTo}</span></th>
              {VENUES.map((venue) => <th key={venue.id} scope="col">{venue.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {VENUES.map((row) => (
              <tr key={row.id}>
                <th scope="row">{row.name}</th>
                {VENUES.map((column) => {
                  const travel = travelBetween(row.id, column.id);
                  return <td key={column.id}>{travel ? t.mapMinutes(travel.minutes) : <None word={t.mapSame} />}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>{t.mapModesTitle}</h3>
      <dl className="mmodes">
        {MODES.map((mode) => (
          <div key={mode}>
            <dt>{modeName(mode, t)}</dt>
            <dd>
              <ul>
                {PAIRS.filter((pair) => pair.mode === mode).map((pair) => (
                  <li key={`${pair.a.id}|${pair.b.id}`}>{`${pair.a.name} – ${pair.b.name}${stations(mode, pair.a, pair.b)}`}</li>
                ))}
              </ul>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
