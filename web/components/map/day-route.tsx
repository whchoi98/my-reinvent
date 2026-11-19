"use client";

import Link from "next/link";

import type { Labels } from "@/lib/labels";
import { listHref } from "@/lib/links";
import { sectionHref, sessionHref } from "@/lib/nav";
import { ADVISED_MIN, type DayRoute, type Leg, MARGIN_MIN, type Stop } from "@/lib/route";
import { MAP_HOSTS, outsideHref } from "@/lib/safe-url";
import type { Lang, Year } from "@/lib/site";
import type { Text } from "@/lib/text";
import { type Point, type Venue, mapWalkHref, modeName, project } from "@/lib/venues";

import { type Box, countRoom, textWidth, venueCountSpot } from "./strip-map";

/** The one year whose venues the map knows. */
const YEAR: Year = 2026;

/** From a venue's centre to where a leg starts or its arrowhead ends: just outside the focus ring. */
const EDGE = 15;
const HEAD_LENGTH = 7;
const HEAD_HALF = 4;
/** How far each of two opposite legs between the same venues moves to its own right, so both show. */
const APART = 3;
/** The badge of order numbers: 12 px digits, padded, as tall as the line of the count it stands in for. */
const BADGE_SIZE = 12;
const BADGE_PAD = 4;
const BADGE_HEIGHT = 15;
/** From the count's baseline down to the bottom of the badge, which is the bottom of the count's halo. */
const BADGE_BELOW = 5;

const round = (value: number) => Math.round(value * 10) / 10;

export type LegLine = { key: string; from: Venue; to: Venue; tight: boolean; start: Point; end: Point; head: Point[] };

/**
 * One straight line per direction between two venues, tight when any leg it draws is: from the edge of one
 * mark to an arrowhead at the edge of the other. When the opposite direction is drawn too, each line moves a
 * little to its own right, so the two run side by side.
 */
export function legLines(route: DayRoute): LegLine[] {
  const pairs = new Map<string, { from: Venue; to: Venue; tight: boolean }>();
  for (const leg of route.legs) {
    if (!leg.from.venue || !leg.to.venue) continue;
    const key = `${leg.from.venue.id}>${leg.to.venue.id}`;
    pairs.set(key, { from: leg.from.venue, to: leg.to.venue, tight: leg.tight || (pairs.get(key)?.tight ?? false) });
  }
  return [...pairs].map(([key, { from, to, tight }]) => {
    const a = project(from.lat, from.lon), b = project(to.lat, to.lon);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
    // `along` steps in the direction of travel, `across` to its right (the y of the map runs down).
    const step = (p: Point, along: number, across = 0): Point => ({ x: p.x + ux * along - uy * across, y: p.y + uy * along + ux * across });
    const side = pairs.has(`${to.id}>${from.id}`) ? APART : 0;
    const tip = step(b, -EDGE, side);
    const base = step(tip, -HEAD_LENGTH);
    return { key, from, to, tight, start: step(a, EDGE, side), end: base, head: [tip, step(base, 0, HEAD_HALF), step(base, 0, -HEAD_HALF)] };
  });
}

export type Badge = { id: string; label: string; box: Box; x: number; y: number };

/** The badge of order numbers of one venue, where the count under its name goes in the venue view. */
export function badgeAt(id: string, label: string): Badge {
  const spot = venueCountSpot(id);
  const width = textWidth(label, BADGE_SIZE) + 2 * BADGE_PAD;
  const left = spot.anchor === "start" ? spot.x : spot.anchor === "end" ? spot.x - width : spot.x - width / 2;
  const bottom = spot.y + BADGE_BELOW, top = bottom - BADGE_HEIGHT;
  // The digits (0.72 em high) sit in the middle of the badge.
  const baseline = (top + bottom) / 2 + 0.36 * BADGE_SIZE;
  return { id, label, x: left + width / 2, y: baseline, box: { id: `badge:${id}`, left, right: left + width, top, bottom } };
}

/** Rising order numbers with runs of consecutive ones joined by an en dash: "1–4", "1–3, 5", "2, 4, 6", "1, 3–5, 7". */
export function stopRuns(numbers: number[]): string {
  const runs: string[] = [];
  for (let i = 0; i < numbers.length; i++) {
    let end = i;
    while (end + 1 < numbers.length && numbers[end + 1] === numbers[end] + 1) end++;
    runs.push(end > i ? `${numbers[i]}–${numbers[end]}` : String(numbers[i]));
    i = end;
  }
  return runs.join(", ");
}

/**
 * The text of a badge: the runs, or the first and the last number ("1…9") when the runs would make the badge
 * wider than the room under the name. The list beside the map names every stop.
 */
export function badgeText(numbers: number[]): string {
  const runs = stopRuns(numbers);
  if (textWidth(runs, BADGE_SIZE) + 2 * BADGE_PAD <= countRoom()) return runs;
  return `${numbers[0]}…${numbers[numbers.length - 1]}`;
}

/** The order numbers of the stops at each venue with a stop, rising, in the order of the first visit. */
export function stopNumbers(route: DayRoute): Map<string, number[]> {
  const orders = new Map<string, number[]>();
  for (const stop of route.stops) if (stop.venue) orders.set(stop.venue.id, [...(orders.get(stop.venue.id) ?? []), stop.order]);
  return orders;
}

/** "1, 3" under a venue visited first and third, for each venue with a stop, in the order of the first visit. */
export function routeBadges(route: DayRoute): Badge[] {
  return [...stopNumbers(route)].map(([id, numbers]) => badgeAt(id, badgeText(numbers)));
}

/**
 * The legs, for the layer under the venues. Assistive technology skips the drawing: the list beside the
 * map says the same in words.
 */
export function RouteLegs({ route, t }: { route: DayRoute; t: Text }) {
  return (
    <g className="vm-route" aria-hidden="true">
      {legLines(route).map((line) => (
        <g key={line.key} className={line.tight ? "vm-leg tight" : "vm-leg"}>
          {line.tight && <title>{`${t.routeTight}: ${t.routeFromTo(line.from.name, line.to.name)}`}</title>}
          <line x1={round(line.start.x)} y1={round(line.start.y)} x2={round(line.end.x)} y2={round(line.end.y)} />
          <path d={`M${line.head.map((p) => `${round(p.x)} ${round(p.y)}`).join(" L")} Z`} />
        </g>
      ))}
    </g>
  );
}

/** The order numbers, for the layer above the venues. */
export function RouteBadges({ route }: { route: DayRoute }) {
  return (
    <g aria-hidden="true">
      {routeBadges(route).map((badge) => (
        <g key={badge.id} className="vm-badge">
          <rect x={round(badge.box.left)} y={round(badge.box.top)} width={round(badge.box.right - badge.box.left)} height={BADGE_HEIGHT} rx={BADGE_HEIGHT / 2} />
          <text x={round(badge.x)} y={round(badge.y)} textAnchor="middle">{badge.label}</text>
        </g>
      ))}
    </g>
  );
}

/** "Venetian에서 MGM Grand로 · 여유 25분, 필요 약 35분 · 모노레일과 걷기, 또는 셔틀"; an overlap replaces the free time. */
export function legText(leg: Leg, t: Text): string {
  const free = leg.gapMin < 0 ? t.routeOverlap(-leg.gapMin) : t.routeFree(leg.gapMin);
  return `${t.routeFromTo(leg.from.venue?.name ?? "", leg.to.venue?.name ?? "")} · ${free}, ${t.routeNeed(leg.needMin)} · ${modeName(leg.mode, t)}`;
}

function LegRow({ leg, t }: { leg: Leg; t: Text }) {
  const way = leg.from.venue && leg.to.venue ? outsideHref(mapWalkHref(leg.from.venue, leg.to.venue), MAP_HOSTS) : null;
  return (
    <p className={leg.tight ? "rleg tight" : "rleg"}>
      {leg.tight && <><span className="rtag">{t.routeTight}</span> </>}
      {legText(leg, t)}
      {way && <> · <a href={way} target="_blank" rel="noopener noreferrer">{t.routeWay}</a></>}
    </p>
  );
}

function StopRow({ stop, label, lang, t }: { stop: Stop; label: Labels; lang: Lang; t: Text }) {
  const { session, slot, pinned } = stop;
  // A venue the map does not know ("various locations") keeps the name the session list gives it.
  const place = stop.venue?.name ?? (slot.venue ? label("venue", slot.venue) : t.routeNoVenue);
  // The catalog's room usually starts with the venue's name ("Caesars Forum | Level 1 | Academy 409"): then it says both.
  const where = slot.room?.startsWith(place) ? slot.room : <>{place}{slot.room && <small>{slot.room}</small>}</>;
  return (
    <div className="rstop">
      <span className="rnum">{stop.order}</span>
      <div>
        {/* The label of the agenda page: the agenda fills free time with recommendations the visitor did not choose. */}
        <span className={pinned ? "badge mine" : "badge"}>{pinned ? t.badgeMine : t.badgePick}</span>
        <time dateTime={`${slot.date}T${slot.start}`}>{`${slot.start} – ${slot.end}`}</time>
        <h3>
          <Link prefetch={false} href={sessionHref(lang, YEAR, session.key)}>
            {session.code && <><span className="mono">{session.code}</span> </>}{session.title}
          </Link>
        </h3>
        <p className="rplace">{where}</p>
      </div>
    </div>
  );
}

/** The saved sessions the agenda could not place, with a link to the agenda page that lists them. */
function Conflicts({ n, lang, t }: { n: number; lang: Lang; t: Text }) {
  const [before, link, after] = t.routeConflicts(n);
  return <p className="meta">{before}<Link prefetch={false} href={sectionHref(lang, YEAR, "agenda")}>{link}</Link>{after}</p>;
}

/** `conflicts`: how many saved sessions of the agenda (on any day) found no free slot. */
type PanelProps = { route: DayRoute | null; conflicts: number; dayLabel: string; label: Labels; lang: Lang; t: Text };

/**
 * The route of one day in words: a summary, the stops in order, each marked saved or recommended, and, in the
 * item of each stop reached from another venue, the leg that leads there. Without stops, one line says so.
 * Either way a line names the saved sessions that did not fit, when there are any.
 */
export function RoutePanel({ route, conflicts, dayLabel, label, lang, t }: PanelProps) {
  // Stops without a venue of the map ("various locations" or none) take no part in the moves.
  const unplaced = route ? route.stops.filter((stop) => !stop.venue).length : 0;
  const summary = route ? t.routeSummary(route.moves, route.travelMin, route.tight) : "";
  return (
    <section className="panel mroute" aria-labelledby="mroute-h">
      <h2 id="mroute-h">{dayLabel}</h2>
      {!route || route.stops.length === 0
        ? (
          <>
            <p className="meta">{t.routeNoDay}</p>
            {conflicts > 0 && <Conflicts n={conflicts} lang={lang} t={t} />}
          </>
        )
        : (
          <>
            <p className="meta">{unplaced > 0 ? `${summary}. ${t.routeUnplaced(unplaced)}` : summary}</p>
            {conflicts > 0 && <Conflicts n={conflicts} lang={lang} t={t} />}
            <p className="meta">{t.routeRule(ADVISED_MIN, MARGIN_MIN)}</p>
            <ol className="rlist">
              {route.stops.map((stop) => {
                const leg = route.legs.find((candidate) => candidate.to.order === stop.order);
                return (
                  <li key={stop.session.key}>
                    {leg && <LegRow leg={leg} t={t} />}
                    <StopRow stop={stop} label={label} lang={lang} t={t} />
                  </li>
                );
              })}
            </ol>
          </>
        )}
    </section>
  );
}

/** Nothing pinned and nothing recommended: no route to draw. */
export function RouteEmpty({ lang, t }: { lang: Lang; t: Text }) {
  return (
    <div className="panel mroute">
      <p>{t.routeEmpty}</p>
      <Link className="btn btn-primary" href={listHref(lang, YEAR)}>{t.findSessions}</Link>
    </div>
  );
}
