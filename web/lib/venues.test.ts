import { describe, expect, it } from "vitest";

import { travelMinutes } from "./travel";
import { MAP_HOSTS, outsideHref } from "./safe-url";
import { text } from "./text";
import {
  MAP_SIZE, MONORAIL, STATIONS, STRIP, TRAVEL, UNKNOWN_TRAVEL, VENUES, mapSearchHref, mapWalkHref, modeName, project, travelMode, venueById,
} from "./venues";

const PAD = 20;
const byId = (id: string) => venueById(id)!;

describe("venues", () => {
  it("lists the six venues from north to south with their stations", () => {
    expect(VENUES.map((v) => v.id)).toEqual(["wynn-encore", "venetian", "caesars-forum", "caesars-palace", "mgm-grand", "allegiant-stadium"]);
    expect(VENUES.map((v) => v.station)).toEqual([null, "Harrah's/The LINQ", "Harrah's/The LINQ", "Flamingo/Caesars Palace", "MGM Grand", null]);
    for (const v of VENUES) if (v.station) expect(STATIONS.map((s) => s.name)).toContain(v.station);
    expect(STATIONS).toHaveLength(5);
  });

  it("finds a venue by id", () => {
    expect(venueById("venetian")?.name).toBe("Venetian");
    expect(venueById("various-locations")).toBeNull();
    expect(venueById(null)).toBeNull();
  });
});

describe("project", () => {
  it("puts north up", () => {
    const north = byId("wynn-encore"), south = byId("allegiant-stadium");
    expect(project(north.lat, north.lon).y).toBeLessThan(project(south.lat, south.lon).y);
  });

  it("keeps every venue, station and line point inside the map with a 20 px margin", () => {
    const points = [...VENUES.map((v) => [v.lat, v.lon]), ...STATIONS.map((s) => [s.lat, s.lon]), ...STRIP, ...MONORAIL];
    const projected = points.map(([lat, lon]) => project(lat, lon));
    for (const p of projected) {
      expect(p.x).toBeGreaterThanOrEqual(PAD - 1e-6);
      expect(p.x).toBeLessThanOrEqual(MAP_SIZE.width - PAD + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(PAD - 1e-6);
      expect(p.y).toBeLessThanOrEqual(MAP_SIZE.height - PAD + 1e-6);
    }
    // the largest scale that fits: the content touches the padding on one axis
    const ys = projected.map((p) => p.y), xs = projected.map((p) => p.x);
    const touchesY = Math.min(...ys) < PAD + 1e-6 && Math.max(...ys) > MAP_SIZE.height - PAD - 1e-6;
    const touchesX = Math.min(...xs) < PAD + 1e-6 && Math.max(...xs) > MAP_SIZE.width - PAD - 1e-6;
    expect(touchesX || touchesY).toBe(true);
  });

  it("draws a degree of longitude shorter than a degree of latitude by the cosine of the mean latitude", () => {
    // Two points on one parallel and two on one meridian, 0.01 degrees apart: a missing cosine makes dx equal dy.
    const west = project(36.11, -115.17);
    const east = project(36.11, -115.16);
    const north = project(36.12, -115.17);
    const lats = [...VENUES.map((v) => v.lat), ...STATIONS.map((s) => s.lat), ...STRIP.map((p) => p[0]), ...MONORAIL.map((p) => p[0])];
    const mean = (Math.min(...lats) + Math.max(...lats)) / 2;
    const ratio = (east.x - west.x) / (west.y - north.y);
    expect(ratio).toBeCloseTo(Math.cos((mean * Math.PI) / 180), 6);
    expect(ratio).toBeLessThan(0.82);
    expect(east.y).toBeCloseTo(west.y, 9);
    expect(north.x).toBeCloseTo(west.x, 9);
  });

  it("centres the content on the axis that has room left", () => {
    const points = [
      ...VENUES.map((v) => project(v.lat, v.lon)), ...STATIONS.map((s) => project(s.lat, s.lon)),
      ...STRIP.map(([lat, lon]) => project(lat, lon)), ...MONORAIL.map(([lat, lon]) => project(lat, lon)),
    ];
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    // East-west is the tight axis: it touches the padding on both sides.
    expect(Math.min(...xs)).toBeCloseTo(PAD, 6);
    expect(Math.max(...xs)).toBeCloseTo(MAP_SIZE.width - PAD, 6);
    // North-south has room: the free space above equals the free space below.
    expect(Math.min(...ys) - PAD).toBeGreaterThan(1);
    expect(Math.min(...ys) - PAD).toBeCloseTo(MAP_SIZE.height - PAD - Math.max(...ys), 6);
  });

  it("scales east-west by the cosine of the latitude so both axes share one scale", () => {
    const a = byId("wynn-encore"), b = byId("allegiant-stadium");
    const pa = project(a.lat, a.lon), pb = project(b.lat, b.lon);
    const screen = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const meanLat = ((a.lat + b.lat) / 2) * (Math.PI / 180);
    const metres = Math.hypot((b.lat - a.lat) * 111_320, (b.lon - a.lon) * 111_320 * Math.cos(meanLat));
    const c = byId("venetian"), d = byId("mgm-grand");
    const pc = project(c.lat, c.lon), pd = project(d.lat, d.lon);
    const screen2 = Math.hypot(pd.x - pc.x, pd.y - pc.y);
    const metres2 = Math.hypot((d.lat - c.lat) * 111_320, (d.lon - c.lon) * 111_320 * Math.cos(meanLat));
    expect(screen / screen2 / (metres / metres2)).toBeGreaterThan(0.95);
    expect(screen / screen2 / (metres / metres2)).toBeLessThan(1.05);
  });
});

describe("monorail", () => {
  const distance = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const along = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p.x - (a.x + along * dx), p.y - (a.y + along * dy));
  };

  it("draws every station on the line, within 2 px", () => {
    const line = MONORAIL.map(([lat, lon]) => project(lat, lon));
    for (const station of STATIONS) {
      const p = project(station.lat, station.lon);
      const nearest = Math.min(...line.slice(1).map((b, i) => distance(p, line[i], b)));
      expect(nearest, station.name).toBeLessThanOrEqual(2);
    }
  });

  it("has the stations as vertices in their order, from the first station in the south to the last in the north", () => {
    const at = STATIONS.map((station) => MONORAIL.findIndex(([lat, lon]) => lat === station.lat && lon === station.lon));
    expect(at.every((index) => index >= 0), at.join(",")).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(at[0]).toBe(0);
    expect(at.at(-1)).toBe(MONORAIL.length - 1);
    for (let i = 1; i < MONORAIL.length; i++) expect(MONORAIL[i][0]).toBeGreaterThan(MONORAIL[i - 1][0]);
  });
});

describe("travelMode", () => {
  const rows: [string, string, string][] = [
    ["venetian", "caesars-forum", "walk"],
    ["venetian", "wynn-encore", "walk"],
    ["venetian", "caesars-palace", "walk"],
    ["caesars-forum", "caesars-palace", "walk"],
    ["caesars-forum", "wynn-encore", "walk-or-shuttle"],
    ["caesars-palace", "wynn-encore", "shuttle"],
    ["mgm-grand", "caesars-forum", "monorail"],
    ["mgm-grand", "caesars-palace", "monorail-walk-or-shuttle"],
    ["mgm-grand", "venetian", "monorail-walk-or-shuttle"],
    ["mgm-grand", "wynn-encore", "shuttle"],
    ["allegiant-stadium", "mgm-grand", "shuttle"],
  ];
  it.each(rows)("%s and %s: %s, in either order", (a, b, mode) => {
    expect(travelMode(a, b)).toBe(mode);
    expect(travelMode(b, a)).toBe(mode);
  });

  it("needs no mode without a move and claims no way for a pair the table does not list", () => {
    expect(travelMode("venetian", "venetian")).toBeNull();
    expect(travelMode("various-locations", "venetian")).toBeNull();
    expect(travelMode("venetian", "various-locations")).toBeNull();
    expect(travelMode(null, "venetian")).toBeNull();
    expect(travelMode("venetian", null)).toBeNull();
    expect(UNKNOWN_TRAVEL).toEqual({ minutes: 45, mode: "unknown" });
    for (const other of ["wynn-encore", "venetian", "caesars-forum", "caesars-palace"]) {
      expect(travelMode("allegiant-stadium", other)).toBe("unknown");
      expect(travelMode(other, "allegiant-stadium")).toBe("unknown");
    }
    // Only the fallback changed: every row of the table keeps its own way.
    for (const row of TRAVEL) expect(travelMode(row.a, row.b)).toBe(row.mode);
    expect(TRAVEL.some((row) => row.mode === "unknown")).toBe(false);
  });

  it("names the unknown way as a pointer to the official app in both languages", () => {
    expect(modeName("unknown", text("ko"))).toBe("공식 앱에서 확인");
    expect(modeName("unknown", text("en"))).toBe("Check the official app");
  });

  it("shares one table with travelMinutes", () => {
    expect(travelMinutes("venetian", "caesars-forum")).toBe(15);
    expect(travelMinutes("wynn-encore", "mgm-grand")).toBe(40);
    expect(travelMinutes("allegiant-stadium", "wynn-encore")).toBe(45);
    expect(travelMinutes("venetian", "venetian")).toBe(0);
    expect(travelMinutes("various-locations", "venetian")).toBe(0);
  });
});

describe("Google Maps links", () => {
  it("builds a search link with four decimals", () => {
    const href = mapSearchHref(byId("venetian"));
    expect(href).toBe("https://www.google.com/maps/search/?api=1&query=36.1217%2C-115.1693");
    expect(outsideHref(href, MAP_HOSTS)).toBe(href);
  });

  it("builds a walking directions link", () => {
    const href = mapWalkHref(byId("venetian"), byId("caesars-forum"));
    expect(href).toBe("https://www.google.com/maps/dir/?api=1&origin=36.1217%2C-115.1693&destination=36.1190%2C-115.1662&travelmode=walking");
    expect(outsideHref(href, MAP_HOSTS)).toBe(href);
  });
});
