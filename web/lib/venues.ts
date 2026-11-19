/**
 * The venues of re:Invent 2026, the monorail stations and the lines of the Strip and the monorail. Positions
 * and lines come from OpenStreetMap; the map drawn from them is a sketch, not a survey. The travel table at
 * the bottom is the one place where pairs, minutes and modes are kept.
 */

import type { Text } from "./text";

/** A suggested way to travel; "unknown" for a pair the table does not list, for which no way is claimed. */
export type Mode = "walk" | "walk-or-shuttle" | "shuttle" | "monorail" | "monorail-walk-or-shuttle" | "unknown";
export type Venue = { id: string; name: string; lat: number; lon: number; station: string | null };
export type Point = { x: number; y: number };

/** North to south. */
export const VENUES: Venue[] = [
  { id: "wynn-encore", name: "Wynn/Encore", lat: 36.1278, lon: -115.1654, station: null },
  { id: "venetian", name: "Venetian", lat: 36.1217, lon: -115.1693, station: "Harrah's/The LINQ" },
  { id: "caesars-forum", name: "Caesars Forum", lat: 36.119, lon: -115.1662, station: "Harrah's/The LINQ" },
  { id: "caesars-palace", name: "Caesars Palace", lat: 36.1166, lon: -115.1768, station: "Flamingo/Caesars Palace" },
  { id: "mgm-grand", name: "MGM Grand", lat: 36.1046, lon: -115.165, station: "MGM Grand" },
  { id: "allegiant-stadium", name: "Allegiant Stadium", lat: 36.0907, lon: -115.1833, station: null },
];

/** Las Vegas Monorail stations, south to north. */
export const STATIONS: { name: string; lat: number; lon: number }[] = [
  { name: "MGM Grand", lat: 36.1026, lon: -115.1678 },
  { name: "Horseshoe/Paris", lat: 36.1123, lon: -115.1674 },
  { name: "Flamingo/Caesars Palace", lat: 36.1162, lon: -115.1686 },
  { name: "Harrah's/The LINQ", lat: 36.1187, lon: -115.1685 },
  { name: "Convention Center", lat: 36.1295, lon: -115.1545 },
];

/** The middle line of South Las Vegas Boulevard, south to north, as [lat, lon]. */
export const STRIP: [number, number][] = [
  [36.089, -115.173], [36.1004, -115.173], [36.1151, -115.1729], [36.118, -115.1729], [36.121, -115.172],
  [36.1239, -115.1704], [36.1269, -115.1683], [36.1303, -115.1661], [36.1327, -115.1646],
];

/**
 * The monorail line, south to north, as [lat, lon]: from the first station to the last, through every
 * station (marked), with the points that shape the curve between them.
 */
export const MONORAIL: [number, number][] = [
  [36.1026, -115.1678], // MGM Grand
  [36.1056, -115.1675],
  [36.1123, -115.1674], // Horseshoe/Paris
  [36.1135, -115.1675], [36.1157, -115.1685],
  [36.1162, -115.1686], // Flamingo/Caesars Palace
  [36.1187, -115.1685], // Harrah's/The LINQ
  [36.1196, -115.1668], [36.1221, -115.1603], [36.1251, -115.1549],
  [36.1295, -115.1545], // Convention Center
];

export const MAP_SIZE = { width: 360, height: 720 };
const PADDING = 20;

const ALL_POINTS: [number, number][] = [
  ...VENUES.map((v): [number, number] => [v.lat, v.lon]),
  ...STATIONS.map((s): [number, number] => [s.lat, s.lon]),
  ...STRIP,
  ...MONORAIL,
];

const LATS = ALL_POINTS.map(([lat]) => lat);
const LONS = ALL_POINTS.map(([, lon]) => lon);
const MIN_LAT = Math.min(...LATS), MAX_LAT = Math.max(...LATS);
const MIN_LON = Math.min(...LONS), MAX_LON = Math.max(...LONS);
const LON_SCALE = Math.cos((((MIN_LAT + MAX_LAT) / 2) * Math.PI) / 180);
const BOX_W = (MAX_LON - MIN_LON) * LON_SCALE, BOX_H = MAX_LAT - MIN_LAT;
const SCALE = Math.min((MAP_SIZE.width - 2 * PADDING) / BOX_W, (MAP_SIZE.height - 2 * PADDING) / BOX_H);
const OFFSET_X = (MAP_SIZE.width - BOX_W * SCALE) / 2;
const OFFSET_Y = (MAP_SIZE.height - BOX_H * SCALE) / 2;

/** Equirectangular, east-west scaled by the cosine of the mean latitude, north up, centred with 20 px padding. */
export function project(lat: number, lon: number): Point {
  return { x: OFFSET_X + (lon - MIN_LON) * LON_SCALE * SCALE, y: OFFSET_Y + (MAX_LAT - lat) * SCALE };
}

export function venueById(id: string | null): Venue | null {
  return id ? (VENUES.find((venue) => venue.id === id) ?? null) : null;
}

/** Door-to-door minutes and the suggested way to travel between two venues: this site's estimates, not AWS data. */
export const TRAVEL: { a: string; b: string; minutes: number; mode: Mode }[] = [
  { a: "venetian", b: "caesars-forum", minutes: 15, mode: "walk" },
  { a: "venetian", b: "wynn-encore", minutes: 15, mode: "walk" },
  { a: "venetian", b: "caesars-palace", minutes: 20, mode: "walk" },
  { a: "caesars-forum", b: "caesars-palace", minutes: 15, mode: "walk" },
  { a: "caesars-forum", b: "wynn-encore", minutes: 25, mode: "walk-or-shuttle" },
  { a: "caesars-palace", b: "wynn-encore", minutes: 30, mode: "shuttle" },
  { a: "mgm-grand", b: "caesars-palace", minutes: 30, mode: "monorail-walk-or-shuttle" },
  { a: "mgm-grand", b: "caesars-forum", minutes: 30, mode: "monorail" },
  { a: "mgm-grand", b: "venetian", minutes: 35, mode: "monorail-walk-or-shuttle" },
  { a: "mgm-grand", b: "wynn-encore", minutes: 40, mode: "shuttle" },
  { a: "allegiant-stadium", b: "mgm-grand", minutes: 30, mode: "shuttle" },
];
/**
 * Minutes and mode for a pair of different venues that is not in the table: an estimate of the minutes, and no
 * way to travel, since the shuttle routes were not verified (the screen sends the visitor to the official app).
 */
export const UNKNOWN_TRAVEL: { minutes: number; mode: Mode } = { minutes: 45, mode: "unknown" };
/** Ids that are not a place to travel to. */
const NOWHERE = new Set(["various-locations"]);

const LOOKUP = new Map(TRAVEL.flatMap((row) => {
  const value = { minutes: row.minutes, mode: row.mode };
  return [[`${row.a}|${row.b}`, value], [`${row.b}|${row.a}`, value]] as const;
}));

/** The table row for a move between two venues, or null when no move is needed. */
export function travelBetween(from: string | null, to: string | null): { minutes: number; mode: Mode } | null {
  if (!from || !to || from === to || NOWHERE.has(from) || NOWHERE.has(to)) return null;
  return LOOKUP.get(`${from}|${to}`) ?? UNKNOWN_TRAVEL;
}

/** The suggested way to get from one venue to another, null when no move is needed. */
export function travelMode(from: string | null, to: string | null): Mode | null {
  return travelBetween(from, to)?.mode ?? null;
}

/** The words for a way to travel, as the map, the route and the assistant write it. */
export function modeName(mode: Mode, t: Text): string {
  switch (mode) {
    case "walk": return t.modeWalk;
    case "walk-or-shuttle": return t.modeWalkOrShuttle;
    case "shuttle": return t.modeShuttle;
    case "monorail": return t.modeMonorail;
    case "monorail-walk-or-shuttle": return t.modeMonorailWalkOrShuttle;
    case "unknown": return t.modeUnknown;
  }
}

const coord = (venue: Venue) => `${venue.lat.toFixed(4)}%2C${venue.lon.toFixed(4)}`;

export function mapSearchHref(venue: Venue): string {
  return `https://www.google.com/maps/search/?api=1&query=${coord(venue)}`;
}

export function mapWalkHref(from: Venue, to: Venue): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${coord(from)}&destination=${coord(to)}&travelmode=walking`;
}
