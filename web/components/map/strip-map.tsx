"use client";

import type { ReactNode } from "react";

import { count } from "@/lib/format";
import { LANGS, type Lang } from "@/lib/site";
import { text } from "@/lib/text";
import { MAP_SIZE, MONORAIL, type Point, STATIONS, STRIP, VENUES, project } from "@/lib/venues";

/** Which side of its square a station's name sits on, and how far it moves down (up when negative). */
export type Placement = { side: "left" | "right"; dy?: number };
/** Where a venue's name sits: beside the mark, or centred under or over it with the count under the name. */
export type VenuePlacement = { side: "left" | "right" | "below" | "above"; dy?: number };
/** A rectangle in map units. `id` names what it belongs to: "venue:<id>", "station:<name>", "strip", "north", "scale". */
export type Box = { id: string; left: number; top: number; right: number; bottom: number };

/** The name of each venue. The tests check that no two names touch and that none leaves the map. */
export const VENUE_LABELS: Record<string, VenuePlacement> = {
  "wynn-encore": { side: "right" },
  venetian: { side: "left" },
  "caesars-forum": { side: "right" },
  // West of it the map has 78 px, too few for the name; level with it on the east sits the Flamingo station.
  "caesars-palace": { side: "below" },
  "mgm-grand": { side: "right" },
  "allegiant-stadium": { side: "right" },
};

/** The name of each monorail station, checked like the venue names. */
export const STATION_LABELS: Record<string, Placement> = {
  "MGM Grand": { side: "left" },
  // East of the line, so it does not read as a third line under the name and count of Caesars Palace.
  "Horseshoe/Paris": { side: "right" },
  // West of the station the name would run over Caesars Palace.
  "Flamingo/Caesars Palace": { side: "right" },
  "Harrah's/The LINQ": { side: "left" },
  "Convention Center": { side: "left" },
};

const VENUE_R = 9;
/** The invisible circle that takes the pointer, larger than the mark for a finger. */
const HIT_R = 18;
/** The focus ring, drawn by hand: SVG groups do not get the CSS outline reliably. */
const RING_R = 13.5;
const DOT_R = 3.5;
/** From the centre of a venue to the near end of its name. */
const VENUE_GAP = 14;
const STOP = 7;
/** From the centre of a station to the near end of its name. */
const STOP_GAP = 8;
const NAME = 13;
const SMALL = 12;
/** From the baseline of a venue's name to the baseline of the count under it. */
const LINE = 15;
/** Air between the focus ring and a name under or over the mark. */
const RING_AIR = 2;
/** From a venue's centre down to the baseline of a name under it: the ring, the air, the capitals (0.72 em). */
const NAME_BELOW = RING_R + 1 + RING_AIR + 0.72 * NAME;
/** From a venue's centre up to the baseline of a count over it: the ring, the air, the descenders (0.25 em). */
const COUNT_ABOVE = RING_R + 1 + RING_AIR + 0.25 * SMALL;
/** Room for the 3 px halo around every text, and half a pixel more. */
const HALO = 2;
/**
 * Assumed width of one character, by font size. Hangul and other wide characters count twice; capitals and
 * digits are wider than the average letter (measured in Chromium with Pretendard, capitals run up to about
 * 1.4 times and digits about 1.1 times), so every assumed width stays at or above the drawn one. The
 * ellipsis of the route badges counts as wide too: bold at 12 px it is drawn 10 px wide.
 */
const CHAR: Record<number, number> = { [NAME]: 7.2, [SMALL]: 6.6 };
const WIDE = /[\u1100-\u11ff\u2026\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/u;
const CAPITAL = /[A-Z]/;
const DIGIT = /[0-9]/;
/** The largest count a venue's label leaves room for. */
const MOST = 9999;
/** Metres in a degree of latitude, on a sphere the size of the earth. */
const METRES_PER_DEGREE = 111_320;
const SCALE_METRES = 500;
/** Where the scale bar starts (its left end) and the top of the north mark. */
const SCALE_AT = { x: 20, y: MAP_SIZE.height - 20 };
const NORTH_AT = { x: MAP_SIZE.width - 24, y: 20 };
const STRIP_NAME = "Las Vegas Blvd";
const STRIP_HALF = 3.5;

export type Anchor = "start" | "middle" | "end";

const at = ([lat, lon]: [number, number]): Point => project(lat, lon);
const round = (value: number) => Math.round(value * 10) / 10;
const points = (list: Point[]) => list.map((p) => `${round(p.x)},${round(p.y)}`).join(" ");

/** The assumed width of a text in map units. */
export function textWidth(value: string, size: number): number {
  let units = 0;
  for (const char of value) units += WIDE.test(char) ? 2 : CAPITAL.test(char) ? 1.4 : DIGIT.test(char) ? 1.15 : 1;
  return units * CHAR[size];
}

/** The box of one line of text: the ascent above the baseline, the descent below, and the halo around. */
function lineBox(id: string, x: number, baseline: number, width: number, size: number, anchor: Anchor): Box {
  const left = anchor === "start" ? x : anchor === "end" ? x - width : x - width / 2;
  return { id, left: left - HALO, right: left + width + HALO, top: baseline - 0.8 * size - HALO, bottom: baseline + 0.25 * size + HALO };
}

function union(id: string, boxes: Box[]): Box {
  return {
    id,
    left: Math.min(...boxes.map((box) => box.left)), right: Math.max(...boxes.map((box) => box.right)),
    top: Math.min(...boxes.map((box) => box.top)), bottom: Math.max(...boxes.map((box) => box.bottom)),
  };
}

type VenueText = { x: number; nameY: number; countY: number; anchor: Anchor };

function venueText(point: Point, placement: VenuePlacement): VenueText {
  const dy = placement.dy ?? 0;
  switch (placement.side) {
    case "left":
    case "right": {
      const right = placement.side === "right";
      // 4.5 below the centre puts the capitals of a 13 px name level with the mark.
      const nameY = point.y + dy + 4.5;
      return { x: right ? point.x + VENUE_GAP : point.x - VENUE_GAP, nameY, countY: nameY + LINE, anchor: right ? "start" : "end" };
    }
    case "below": {
      const nameY = point.y + dy + NAME_BELOW;
      return { x: point.x, nameY, countY: nameY + LINE, anchor: "middle" };
    }
    case "above": {
      const countY = point.y + dy - COUNT_ABOVE;
      return { x: point.x, nameY: countY - LINE, countY, anchor: "middle" };
    }
  }
}

/** The box of a venue's name with the count under it, `count` being the widest count to leave room for. */
export function venueLabelBox(id: string, point: Point, name: string, placement: VenuePlacement, count: string): Box {
  const label = venueText(point, placement);
  return union(id, [
    lineBox(id, label.x, label.nameY, textWidth(name, NAME), NAME, label.anchor),
    lineBox(id, label.x, label.countY, textWidth(count, SMALL), SMALL, label.anchor),
  ]);
}

/**
 * Where the line of the count under a venue's name goes: its x, its baseline and its anchor. The labels leave
 * room for it, so the route view puts its order numbers there, where it draws no count.
 */
export function venueCountSpot(id: string): { x: number; y: number; anchor: Anchor } {
  const label = venueText(VENUE_POINTS.get(id)!, VENUE_LABELS[id]);
  return { x: label.x, y: label.countY, anchor: label.anchor };
}

/**
 * How wide a box drawn from the count spot may be and stay inside the room the labels keep for the count:
 * the widest count in the language that keeps less, and the halo on its far side.
 */
export function countRoom(): number {
  return Math.min(...LANGS.map((lang) => textWidth(text(lang).mapSessions(count(MOST)), SMALL))) + HALO;
}

type StationText = { x: number; y: number; anchor: Anchor };

function stationText(point: Point, placement: Placement): StationText {
  const right = placement.side === "right";
  return { x: right ? point.x + STOP_GAP : point.x - STOP_GAP, y: point.y + (placement.dy ?? 0) + 4, anchor: right ? "start" : "end" };
}

/** The x of a polyline (running north to south or back) at a height. */
function xAt(line: Point[], y: number): number {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    if ((y - a.y) * (y - b.y) <= 0 && a.y !== b.y) return a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
  }
  return line[0].x;
}

const STRIP_POINTS = STRIP.map(at);
const RAIL_POINTS = MONORAIL.map(at);
const VENUE_POINTS = new Map(VENUES.map((venue) => [venue.id, project(venue.lat, venue.lon)]));
const STATION_POINTS = new Map(STATIONS.map((station) => [station.name, project(station.lat, station.lon)]));

/**
 * The Strip's name reads upward beside the middle of the southern third of the line, on its west side.
 * Rotated a quarter turn back, the letters rise to the west of the baseline and the descenders reach east.
 */
function stripName(): { x: number; y: number } {
  const ys = STRIP_POINTS.map((p) => p.y);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  const y = top + ((bottom - top) * 5) / 6;
  return { x: xAt(STRIP_POINTS, y) - STRIP_HALF - 0.25 * SMALL - HALO, y };
}

/** The length in map units of 500 m: the projection keeps one scale over the whole map. */
export function scaleBarLength(): number {
  const [lat, lon] = STRIP[0];
  return project(lat, lon).y - project(lat + SCALE_METRES / METRES_PER_DEGREE, lon).y;
}

/** Every name on the map, with room for the largest count under a venue's name. */
export function labelBoxes(lang: Lang): Box[] {
  const most = text(lang).mapSessions(count(MOST));
  const venues = VENUES.map((venue) =>
    venueLabelBox(`venue:${venue.id}`, VENUE_POINTS.get(venue.id)!, venue.name, VENUE_LABELS[venue.id], most));
  const stations = STATIONS.map((station) => {
    const label = stationText(STATION_POINTS.get(station.name)!, STATION_LABELS[station.name]);
    return lineBox(`station:${station.name}`, label.x, label.y, textWidth(station.name, SMALL), SMALL, label.anchor);
  });
  const name = stripName();
  const length = textWidth(STRIP_NAME, SMALL);
  const strip: Box = {
    id: "strip", left: name.x - 0.8 * SMALL - HALO, right: name.x + 0.25 * SMALL + HALO,
    top: name.y - length / 2 - HALO, bottom: name.y + length / 2 + HALO,
  };
  const north = union("north", [
    lineBox("north", NORTH_AT.x, NORTH_AT.y + 12, textWidth("N", SMALL), SMALL, "middle"),
    { id: "north", left: NORTH_AT.x - 6, right: NORTH_AT.x + 6, top: NORTH_AT.y + 17, bottom: NORTH_AT.y + 43 },
  ]);
  const bar = scaleBarLength();
  const scale = union("scale", [
    lineBox("scale", SCALE_AT.x, SCALE_AT.y - 9, textWidth(`${SCALE_METRES} m`, SMALL), SMALL, "start"),
    { id: "scale", left: SCALE_AT.x - 1, right: SCALE_AT.x + bar + 1, top: SCALE_AT.y - 6, bottom: SCALE_AT.y + 1 },
  ]);
  return [...venues, ...stations, strip, north, scale];
}

/** The drawn marks: venue circles with their widest stroke, station squares with theirs. */
export function markerBoxes(): Box[] {
  const venues = VENUES.map((venue) => {
    const p = VENUE_POINTS.get(venue.id)!, r = VENUE_R + 1.5;
    return { id: `venue:${venue.id}`, left: p.x - r, right: p.x + r, top: p.y - r, bottom: p.y + r };
  });
  const stations = STATIONS.map((station) => {
    const p = STATION_POINTS.get(station.name)!, half = STOP / 2 + 0.75;
    return { id: `station:${station.name}`, left: p.x - half, right: p.x + half, top: p.y - half, bottom: p.y + half };
  });
  return [...venues, ...stations];
}

/** Enter and Space press a venue, as they press a button. A key held down presses it once. */
export function pressKey(event: { key: string; repeat?: boolean; preventDefault: () => void }, act: () => void): void {
  if (event.repeat) return;
  if (event.key !== "Enter" && event.key !== " ") return;
  event.preventDefault();
  act();
}

type Props = {
  lang: Lang;
  /** The id of the chosen venue. */
  selected: string | null;
  /** Sessions per venue id; without it no counts are drawn. */
  counts?: ReadonlyMap<string, number> | null;
  /**
   * The order numbers of the stops per venue id, for the map of a route. A venue is then a plain button (it
   * opens the venue), named with its stops, and not a toggle.
   */
  stops?: ReadonlyMap<string, number[]> | null;
  onSelect: (id: string) => void;
  /**
   * Drawn over the Strip and under the monorail, the stations and the venues, whose names keep their halo
   * over it (the legs of a route).
   */
  underlay?: ReactNode;
  /** Drawn above the venues and under the north mark and the scale (a route, say). */
  children?: ReactNode;
};

/**
 * The schematic map of the venues: the Strip, an underlay, the monorail and its stations, the venues as
 * buttons, an overlay, then the north mark and the scale. Drawn in a 360 by 720 box from the positions in venues.ts.
 */
export function StripMap({ lang, selected, counts, stops, onSelect, underlay, children }: Props) {
  const t = text(lang);
  const name = stripName();
  const bar = scaleBarLength();
  return (
    <svg className="vmap" viewBox={`0 0 ${MAP_SIZE.width} ${MAP_SIZE.height}`} role="group" aria-label={t.mapAria}>
      <g aria-hidden="true">
        <polyline className="vm-strip" points={points(STRIP_POINTS)} />
        <text className="vm-small" x={round(name.x)} y={round(name.y)} textAnchor="middle" transform={`rotate(-90 ${round(name.x)} ${round(name.y)})`}>
          {STRIP_NAME}
        </text>
      </g>
      {underlay}
      <g aria-hidden="true">
        <polyline className="vm-rail" points={points(RAIL_POINTS)} />
        {STATIONS.map((station) => {
          const p = STATION_POINTS.get(station.name)!;
          const label = stationText(p, STATION_LABELS[station.name]);
          return (
            <g key={station.name}>
              <rect className="vm-stop" x={round(p.x - STOP / 2)} y={round(p.y - STOP / 2)} width={STOP} height={STOP} />
              <text className="vm-small" x={round(label.x)} y={round(label.y)} textAnchor={label.anchor}>{station.name}</text>
            </g>
          );
        })}
      </g>
      <g>
        {VENUES.map((venue) => {
          const p = VENUE_POINTS.get(venue.id)!;
          const label = venueText(p, VENUE_LABELS[venue.id]);
          const chosen = venue.id === selected;
          const n = counts ? (counts.get(venue.id) ?? 0) : null;
          const sessions = n === null ? null : t.mapSessions(count(n));
          const numbers = stops?.get(venue.id);
          const extra = stops ? (numbers?.length ? t.routeVenueStops(numbers) : null) : sessions;
          const select = () => onSelect(venue.id);
          return (
            <g key={venue.id} className="vm-venue" role="button" tabIndex={0} aria-pressed={stops ? undefined : chosen}
              aria-label={extra ? `${venue.name}, ${extra}` : venue.name}
              onClick={select} onKeyDown={(event) => pressKey(event, select)}>
              <circle className="vm-hit" cx={round(p.x)} cy={round(p.y)} r={HIT_R} />
              <circle className="vm-ring" cx={round(p.x)} cy={round(p.y)} r={RING_R} />
              <circle className="vm-mark" cx={round(p.x)} cy={round(p.y)} r={VENUE_R} />
              {chosen && <circle className="vm-dot" cx={round(p.x)} cy={round(p.y)} r={DOT_R} />}
              <text className="vm-name" x={round(label.x)} y={round(label.nameY)} textAnchor={label.anchor}>{venue.name}</text>
              {sessions && <text className="vm-small" x={round(label.x)} y={round(label.countY)} textAnchor={label.anchor}>{sessions}</text>}
            </g>
          );
        })}
      </g>
      {children}
      <g className="vm-north" aria-hidden="true">
        <text className="vm-small vm-n" x={NORTH_AT.x} y={NORTH_AT.y + 12} textAnchor="middle">N</text>
        <path className="vm-head" d={`M${NORTH_AT.x} ${NORTH_AT.y + 18} l5 10 h-10 z`} />
        <path d={`M${NORTH_AT.x} ${NORTH_AT.y + 28} V${NORTH_AT.y + 42}`} />
      </g>
      <g className="vm-scale" aria-hidden="true">
        <path d={`M${SCALE_AT.x} ${SCALE_AT.y - 5} V${SCALE_AT.y} H${round(SCALE_AT.x + bar)} V${SCALE_AT.y - 5}`} />
        <text className="vm-small" x={SCALE_AT.x} y={SCALE_AT.y - 9}>{`${SCALE_METRES} m`}</text>
      </g>
    </svg>
  );
}
