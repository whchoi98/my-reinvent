import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Loaded } from "@/lib/data";
import { session, slot } from "@/lib/fixtures";
import { listHref } from "@/lib/links";
import { AWS_HOSTS, MAP_HOSTS, outsideHref } from "@/lib/safe-url";
import { text } from "@/lib/text";
import type { IndexFile } from "@/lib/types";
import { MAP_SIZE, STATIONS, TRAVEL, VENUES, mapSearchHref, project, venueById } from "@/lib/venues";

import {
  type Box, STATION_LABELS, StripMap, VENUE_LABELS, labelBoxes, markerBoxes, pressKey, scaleBarLength, textWidth, venueLabelBox,
} from "./strip-map";
import { MAP_DAYS, type MapQuery, MapBody, VenueMapView, parseMapQuery, toMapSearch, venueCounts } from "./venue-map";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

// The index is the only fetch of the screen; the test decides what the hook answers.
const hook = vi.hoisted(() => ({ state: { status: "loading" } as unknown }));
vi.mock("@/lib/data", async (original) => ({
  ...(await original<typeof import("@/lib/data")>()),
  useLoad: () => ({ state: hook.state, retry: () => {} }),
}));

const SESSIONS = [
  // Two slots at the same venue on two days: once per venue for the whole week.
  session("A1", { times: [slot("2026-11-30", "09:00", "10:00", "venetian"), slot("2026-12-01", "09:00", "10:00", "venetian")] }),
  session("A2", { times: [slot("2026-11-30", "11:00", "12:00", "mgm-grand")] }),
  session("A3", { times: [slot("2026-12-01", "11:00", "12:00", "venetian"), slot("2026-12-01", "13:00", "14:00", "caesars-forum")] }),
  session("A4", { times: [slot("2026-11-29", "15:00", "16:00", "caesars-forum")] }),
  session("A5", { times: [slot("2026-12-02", "09:00", "10:00", "various-locations")] }),
];
const DAY_LABELS = [
  { id: "2026-11-29", label: "11월 29일 (일)" }, { id: "2026-11-30", label: "11월 30일 (월)" },
  { id: "2026-12-01", label: "12월 1일 (화)" }, { id: "2026-12-02", label: "12월 2일 (수)" },
];
const INDEX: IndexFile = {
  year: 2026, lang: "ko", generatedAt: "2026-11-19T00:00:00+00:00", sessions: SESSIONS,
  facets: { topic: [], service: [], role: [], industry: [], interest: [], type: [], venue: [], level: [], day: DAY_LABELS },
};
const NONE: MapQuery = { view: "venues", day: "", venue: "" };

const body = (query: Partial<MapQuery> = {}, lang: "ko" | "en" = "ko") =>
  renderToStaticMarkup(<MapBody index={INDEX} query={{ ...NONE, ...query }} onChange={() => {}} lang={lang} />);
const svgOf = (html: string) => html.slice(html.indexOf("<svg"), html.indexOf("</svg>") + 6);
const venueGroups = (html: string) => [...svgOf(html).matchAll(/<g [^>]*role="button"[^>]*>/g)].map((match) => match[0]);
const attr = (tag: string, name: string) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? null;
const unescape = (value: string) => value.replaceAll("&amp;", "&").replaceAll("&#x27;", "'");

beforeEach(() => { hook.state = { status: "loading" }; });

describe("StripMap", () => {
  const map = (selected: string | null = null, counts?: Map<string, number>, lang: "ko" | "en" = "ko") =>
    renderToStaticMarkup(<StripMap lang={lang} selected={selected} counts={counts} onSelect={() => {}} />);

  it("is one SVG of 360 by 720 with a label for assistive technology", () => {
    const html = map();
    expect(html).toMatch(/^<svg [^>]*viewBox="0 0 360 720"/);
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="행사장 약도"');
    expect(map(null, undefined, "en")).toContain('aria-label="Venue map"');
    expect(html.match(/<svg/g)).toHaveLength(1);
  });

  it("draws the six venues as keyboard buttons with their names", () => {
    const html = map();
    const groups = venueGroups(html);
    expect(groups).toHaveLength(6);
    for (const group of groups) {
      expect(attr(group, "tabindex")).toBe("0");
      expect(attr(group, "aria-pressed")).toBe("false");
    }
    expect(groups.map((group) => unescape(attr(group, "aria-label") ?? ""))).toEqual(VENUES.map((venue) => venue.name));
    for (const venue of VENUES) expect(html).toContain(`>${venue.name}</text>`);
  });

  it("names the five monorail stations and the Strip, with a north mark and a 500 m scale", () => {
    const html = unescape(map());
    for (const station of STATIONS) expect(html).toContain(`>${station.name}</text>`);
    expect(html).toContain(">Las Vegas Blvd</text>");
    expect(html).toContain(">N</text>");
    expect(html).toContain(">500 m</text>");
  });

  it("presses only the chosen venue and marks it with more than colour", () => {
    const html = map("venetian");
    const pressed = venueGroups(html).filter((group) => attr(group, "aria-pressed") === "true");
    expect(pressed).toHaveLength(1);
    expect(attr(pressed[0], "aria-label")).toBe("Venetian");
    // The filled centre dot is drawn for the chosen venue alone.
    expect(svgOf(html).match(/class="vm-dot"/g)).toHaveLength(1);
    expect(map().includes('class="vm-dot"')).toBe(false);
  });

  it("shows the session count under each name when counts are given", () => {
    const counts = new Map([["venetian", 12], ["mgm-grand", 1]]);
    const html = map(null, counts);
    expect(html).toContain(">12 세션</text>");
    expect(html).toContain('aria-label="Venetian, 12 세션"');
    expect(html).toContain('aria-label="Wynn/Encore, 0 세션"');
    const en = map(null, counts, "en");
    expect(en).toContain(">12 sessions</text>");
    expect(en).toContain(">1 session</text>");
    expect(map()).not.toContain("세션");
  });

  it("draws an overlay passed as children above the venues", () => {
    const html = renderToStaticMarkup(
      <StripMap lang="ko" selected={null} onSelect={() => {}}><circle className="overlay-test" cx={1} cy={1} r={1} /></StripMap>,
    );
    expect(html).toContain('class="overlay-test"');
    expect(html.indexOf('class="overlay-test"')).toBeGreaterThan(html.lastIndexOf('role="button"'));
  });

  it("chooses a venue with Enter and Space, not with other keys", () => {
    for (const key of ["Enter", " "]) {
      const act = vi.fn(), preventDefault = vi.fn();
      pressKey({ key, preventDefault }, act);
      expect(act).toHaveBeenCalledTimes(1);
      expect(preventDefault).toHaveBeenCalledTimes(1);
    }
    const act = vi.fn();
    pressKey({ key: "a", preventDefault: () => {} }, act);
    expect(act).not.toHaveBeenCalled();
  });

  it("ignores a key held down, so the choice does not flip back and forth", () => {
    const act = vi.fn();
    for (const key of ["Enter", " "]) pressKey({ key, repeat: true, preventDefault: () => {} }, act);
    expect(act).not.toHaveBeenCalled();
  });

  it("puts the Caesars Palace name centred under its marker, the count under the name", () => {
    expect(VENUE_LABELS["caesars-palace"]).toEqual({ side: "below" });
    const html = map(null, new Map([["caesars-palace", 7]]));
    const group = html.match(/<g [^>]*aria-label="Caesars Palace, 7 세션"[^>]*>(.*?)<\/g>/)?.[1] ?? "";
    const mark = group.match(/<circle class="vm-mark" cx="([^"]*)" cy="([^"]*)" r="([^"]*)"/)!;
    const name = group.match(/<text class="vm-name" x="([^"]*)" y="([^"]*)" text-anchor="([^"]*)">Caesars Palace<\/text>/)!;
    const sessions = group.match(/<text class="vm-small" x="([^"]*)" y="([^"]*)" text-anchor="([^"]*)">7 세션<\/text>/)!;
    expect(name[1]).toBe(mark[1]);
    expect(sessions[1]).toBe(mark[1]);
    expect(name[3]).toBe("middle");
    expect(sessions[3]).toBe("middle");
    // The tops of the capitals (about 0.72 of the size above the baseline) clear the focus ring.
    expect(Number(name[2]) - 0.72 * 13).toBeGreaterThan(Number(mark[2]) + 14.5);
    expect(Number(sessions[2])).toBeGreaterThan(Number(name[2]));
  });
});

describe("label placement", () => {
  const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  it("assumes no text narrower than Chromium draws it with Pretendard", () => {
    // [text, font size, width measured on the page (getComputedTextLength)]
    const measured: [string, number, number][] = [
      ["MGM Grand", 13, 75.8], ["Wynn/Encore", 13, 83.5], ["Caesars Forum", 13, 94.7], ["Caesars Palace", 13, 97.3],
      ["Allegiant Stadium", 13, 111.1], ["Venetian", 13, 56.0], ["MGM Grand", 12, 66.3], ["Flamingo/Caesars Palace", 12, 140.4],
      ["Harrah's/The LINQ", 12, 101.6], ["Convention Center", 12, 105.9], ["Horseshoe/Paris", 12, 92.2], ["Las Vegas Blvd", 12, 82.7],
      ["900 sessions", 12, 74.9], ["900 세션", 12, 47.4], ["500 m", 12, 35.3], ["N", 12, 8.6],
    ];
    for (const [value, size, width] of measured) expect(textWidth(value, size), `${value} ${size}px`).toBeGreaterThanOrEqual(width);
  });

  it("centres a name under or over its venue, with the count under the name, clear of the mark", () => {
    const point = { x: 100, y: 200 };
    const count = "9,999 sessions";
    for (const side of ["below", "above"] as const) {
      const box = venueLabelBox("venue:test", point, "Caesars Palace", { side }, count);
      expect((box.left + box.right) / 2, side).toBeCloseTo(point.x, 6);
      expect(box.right - box.left, side).toBeCloseTo(Math.max(textWidth("Caesars Palace", 13), textWidth(count, 12)) + 4, 6);
      if (side === "below") expect(box.top).toBeGreaterThanOrEqual(point.y + 10.5);
      else expect(box.bottom).toBeLessThanOrEqual(point.y - 10.5);
    }
    // Beside the mark, as before.
    const right = venueLabelBox("venue:test", point, "Venetian", { side: "right" }, count);
    expect(right.left).toBeCloseTo(point.x + 14 - 2, 6);
  });

  it("has one entry per venue and per station", () => {
    expect(Object.keys(VENUE_LABELS).sort()).toEqual(VENUES.map((venue) => venue.id).sort());
    expect(Object.keys(STATION_LABELS).sort()).toEqual(STATIONS.map((station) => station.name).sort());
  });

  for (const lang of ["ko", "en"] as const) {
    it(`keeps every label apart from the others and from the other markers, inside the map (${lang})`, () => {
      const labels = labelBoxes(lang);
      // Six venues, five stations, the Strip, the north mark and the scale.
      expect(labels).toHaveLength(14);
      for (let i = 0; i < labels.length; i++) {
        for (let j = i + 1; j < labels.length; j++) expect(overlap(labels[i], labels[j]), `${labels[i].id} / ${labels[j].id}`).toBe(false);
      }
      for (const label of labels) {
        for (const marker of markerBoxes()) {
          if (marker.id !== label.id) expect(overlap(label, marker), `${label.id} / marker ${marker.id}`).toBe(false);
        }
        expect(label.left, label.id).toBeGreaterThanOrEqual(0);
        expect(label.top, label.id).toBeGreaterThanOrEqual(0);
        expect(label.right, label.id).toBeLessThanOrEqual(MAP_SIZE.width);
        expect(label.bottom, label.id).toBeLessThanOrEqual(MAP_SIZE.height);
      }
    });
  }

  it("draws the scale bar 500 m long at the scale of the map", () => {
    // Metres per pixel from two venues far apart, by the haversine distance.
    const a = venueById("wynn-encore")!, b = venueById("allegiant-stadium")!;
    const rad = (deg: number) => (deg * Math.PI) / 180;
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
    const metres = 2 * 6_371_008.8 * Math.asin(Math.sqrt(h));
    const pa = project(a.lat, a.lon), pb = project(b.lat, b.lon);
    const perPixel = metres / Math.hypot(pb.x - pa.x, pb.y - pa.y);
    expect(scaleBarLength() * perPixel).toBeGreaterThan(495);
    expect(scaleBarLength() * perPixel).toBeLessThan(505);
  });
});

describe("map query", () => {
  it("reads the day of the event week, a known venue and the route view from the address", () => {
    expect(parseMapQuery("?day=2026-11-29&venue=venetian&view=route")).toEqual({ view: "route", day: "2026-11-29", venue: "venetian" });
    expect(parseMapQuery("?day=2026-12-04")).toEqual({ view: "venues", day: "2026-12-04", venue: "" });
    expect(parseMapQuery("?day=2026-12-05&venue=various-locations&view=list")).toEqual(NONE);
    expect(parseMapQuery("")).toEqual(NONE);
  });

  it("writes only what differs from the defaults", () => {
    expect(toMapSearch(NONE)).toBe("");
    expect(toMapSearch({ view: "route", day: "2026-11-30", venue: "mgm-grand" })).toBe("?day=2026-11-30&venue=mgm-grand&view=route");
    expect(parseMapQuery(toMapSearch({ view: "venues", day: "2026-12-01", venue: "venetian" }))).toEqual({ view: "venues", day: "2026-12-01", venue: "venetian" });
  });

  it("offers Sunday to Friday of the event week", () => {
    expect(MAP_DAYS).toEqual(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
  });
});

describe("venueCounts", () => {
  it("counts a session once per venue, on one day or the whole week", () => {
    expect(Object.fromEntries(venueCounts(SESSIONS, "2026-11-30"))).toEqual({ venetian: 1, "mgm-grand": 1 });
    expect(Object.fromEntries(venueCounts(SESSIONS, "2026-12-01"))).toEqual({ venetian: 2, "caesars-forum": 1 });
    expect(Object.fromEntries(venueCounts(SESSIONS, ""))).toEqual({ venetian: 2, "mgm-grand": 1, "caesars-forum": 2 });
  });

  it("counts a session with two slots at one venue on one day once, on that day and over the week", () => {
    const twice = [session("B1", { times: [slot("2026-12-02", "09:00", "10:00", "mgm-grand"), slot("2026-12-02", "14:00", "15:00", "mgm-grand")] })];
    expect(Object.fromEntries(venueCounts(twice, "2026-12-02"))).toEqual({ "mgm-grand": 1 });
    expect(Object.fromEntries(venueCounts(twice, ""))).toEqual({ "mgm-grand": 1 });
  });
});

describe("MapBody", () => {
  it("draws the day chips: All, then Sunday to Friday with the names of the session list", () => {
    const html = body();
    expect(html).toContain('<div class="chips mdays" role="group" aria-label="날짜">');
    expect(html).toContain('<button type="button" class="chip" aria-pressed="true">전체</button>');
    expect(html).toContain('<button type="button" class="chip" aria-pressed="false">11월 29일 (일)</button>');
    // A day the index does not name gets the same kind of name.
    expect(html).toContain('<button type="button" class="chip" aria-pressed="false">12월 4일 (금)</button>');
    const chosen = body({ day: "2026-11-30" });
    expect(chosen).toContain('<button type="button" class="chip" aria-pressed="true">11월 30일 (월)</button>');
    expect(chosen).toContain('<button type="button" class="chip" aria-pressed="false">전체</button>');
    expect(body({}, "en")).toContain('<button type="button" class="chip" aria-pressed="false">Fri, Dec 4</button>');
  });

  it("counts the sessions of the chosen day on the map and in the list", () => {
    const monday = body({ day: "2026-11-30" });
    expect(monday).toContain('aria-label="Venetian, 1 세션"');
    expect(monday).toContain('aria-label="Caesars Forum, 0 세션"');
    const tuesday = body({ day: "2026-12-01" });
    expect(tuesday).toContain('aria-label="Venetian, 2 세션"');
    expect(tuesday).toContain('aria-label="Caesars Forum, 1 세션"');
    expect(tuesday).toContain('aria-label="MGM Grand, 0 세션"');
    const week = body();
    expect(week).toContain('aria-label="Caesars Forum, 2 세션"');
  });

  it("lists the six venues north to south with sessions and the nearest station when none is chosen", () => {
    const html = unescape(body({ day: "2026-12-01" }));
    const rows = [...html.matchAll(/<button type="button" class="vrow"[^>]*>(.*?)<\/button>/g)].map((match) => match[1]);
    expect(rows).toHaveLength(6);
    expect(rows.map((row) => row.match(/<span class="vname">([^<]*)<\/span>/)?.[1])).toEqual(VENUES.map((venue) => venue.name));
    expect(rows[1]).toContain("2 세션");
    expect(rows[1]).toContain("Harrah's/The LINQ");
    expect(rows[0]).toContain('<span aria-hidden="true">–</span><span class="sr">가까운 역 없음</span>');
    expect(html).toContain("가까운 모노레일 역");
    expect(body({}, "en")).toContain('<span aria-hidden="true">–</span><span class="sr">No station nearby</span>');
  });

  it("shows the chosen venue with its sessions, links and travel times to the other venues", () => {
    const html = body({ day: "2026-11-30", venue: "mgm-grand" });
    expect(html).not.toContain('class="vrow"');
    expect(html).toContain(">MGM Grand</h2>");
    expect(html).toContain("11월 30일 (월) 세션 1개");
    expect(html).toContain(`href="${listHref("ko", 2026, { facets: { venue: ["mgm-grand"], day: ["2026-11-30"] } }).replaceAll("&", "&amp;")}"`);
    expect(html).toContain(">이 행사장의 세션 보기</a>");
    expect(html).toContain(">모든 행사장 보기</button>");
    const rows = [...html.matchAll(/<tr><th scope="row">([^<]*)<\/th><td>([^<]*)<\/td><td>([^<]*)<\/td><\/tr>/g)].map((match) => match.slice(1));
    // Shortest first; equal times keep the north-to-south order.
    expect(rows).toEqual([
      ["Caesars Forum", "30분", "모노레일"],
      ["Caesars Palace", "30분", "모노레일과 걷기, 또는 셔틀"],
      ["Allegiant Stadium", "30분", "셔틀"],
      ["Venetian", "35분", "모노레일과 걷기, 또는 셔틀"],
      ["Wynn/Encore", "40분", "셔틀"],
    ]);
    // The whole week links to the venue alone.
    expect(body({ venue: "mgm-grand" })).toContain(`href="${listHref("ko", 2026, { facets: { venue: ["mgm-grand"] } })}"`);
    expect(body({ venue: "mgm-grand" })).toContain("행사 기간 세션 1개");
  });

  it("names every way to travel in both languages", () => {
    const ko = body({ venue: "venetian" });
    expect(ko).toContain("<td>걷기</td>");
    const forum = body({ venue: "wynn-encore" });
    expect(forum).toContain("<td>걷기 또는 셔틀</td>");
    const en = body({ venue: "mgm-grand" }, "en");
    for (const words of ["Monorail", "Monorail and a walk, or shuttle", "Shuttle"]) expect(en).toContain(`<td>${words}</td>`);
    expect(body({ venue: "venetian" }, "en")).toContain("<td>Walk</td>");
    expect(body({ venue: "wynn-encore" }, "en")).toContain("<td>Walk or shuttle</td>");
    expect(en).toContain("<td>35 min</td>");
  });

  it("heads the way column as a suggestion and claims no way for a pair the table does not list", () => {
    const ko = body({ venue: "allegiant-stadium" });
    expect(ko).toContain('<th scope="col">권하는 이동 방법</th>');
    const rows = [...unescape(ko).matchAll(/<tr><th scope="row">([^<]*)<\/th><td>([^<]*)<\/td><td>([^<]*)<\/td><\/tr>/g)].map((match) => match.slice(1));
    expect(rows).toEqual([
      ["MGM Grand", "30분", "셔틀"],
      ["Wynn/Encore", "45분", "공식 앱에서 확인"],
      ["Venetian", "45분", "공식 앱에서 확인"],
      ["Caesars Forum", "45분", "공식 앱에서 확인"],
      ["Caesars Palace", "45분", "공식 앱에서 확인"],
    ]);
    const en = body({ venue: "allegiant-stadium" }, "en");
    expect(en).toContain('<th scope="col">Suggested way</th>');
    expect(en).toContain("<td>Check the official app</td>");
  });

  it("links to Google Maps only through the allow list", () => {
    const html = body({ venue: "venetian" });
    const href = unescape(html.match(/href="([^"]*google[^"]*)"/)?.[1] ?? "");
    expect(href).toBe(mapSearchHref(venueById("venetian")!));
    expect(outsideHref(href, MAP_HOSTS)).toBe(href);
    expect(html).toContain(">Google 지도에서 열기</a>");
    expect(body({ venue: "venetian" }, "en")).toContain(">Open in Google Maps</a>");
  });

  it("draws the full matrix as a table with headers, a dash on the diagonal and minutes elsewhere", () => {
    const html = unescape(body());
    const table = html.slice(html.indexOf('<table class="mtable matrix"'), html.indexOf("</table>", html.indexOf('<table class="mtable matrix"')));
    // The corner is a header too, named for assistive technology only.
    expect(table).toContain('<thead><tr><th scope="col"><span class="sr">행사장</span></th><th scope="col">Wynn/Encore</th>');
    expect(table).not.toContain("<td></td>");
    expect(table.match(/<th scope="col">/g)).toHaveLength(7);
    expect(table.match(/<th scope="row">/g)).toHaveLength(6);
    expect(unescape(body({}, "en"))).toContain('<thead><tr><th scope="col"><span class="sr">Venue</span></th>');
    expect(table.match(/<span aria-hidden="true">–<\/span>/g)).toHaveLength(6);
    // Wynn/Encore to Allegiant Stadium is not in the table of pairs: the default 45 minutes.
    const wynn = table.match(/<tr><th scope="row">Wynn\/Encore<\/th>(.*?)<\/tr>/)?.[1] ?? "";
    expect([...wynn.matchAll(/<td>(.*?)<\/td>/g)].map((match) => match[1].replace(/<[^>]+>/g, ""))).toEqual(["–같은 행사장", "15분", "25분", "30분", "40분", "45분"]);
    expect(html).toContain("행사장 사이 이동 시간");
  });

  it("names the matrix once, on the table, while the box around it still scrolls with the keyboard", () => {
    const html = body();
    expect(html.match(/aria-labelledby="mmatrix-h"/g)).toHaveLength(1);
    expect(html).toContain('<table class="mtable matrix" aria-labelledby="mmatrix-h">');
    expect(html).toContain('<section class="mmatrix">');
    const box = html.match(/<div class="panel mwrap"[^>]*>/)?.[0] ?? "";
    expect(box).toContain('tabindex="0"');
    expect(box).not.toContain("aria-labelledby");
    expect(box).not.toContain('role="region"');
  });

  it("explains the way to travel for every pair, with the stations of the monorail", () => {
    const html = unescape(body());
    const modes = html.slice(html.indexOf('<dl class="mmodes">'), html.indexOf("</dl>"));
    expect(modes.match(/<dt>/g)).toHaveLength(6);
    expect(modes.match(/<li>/g)).toHaveLength(15);
    expect(modes).toContain("<li>Caesars Forum – MGM Grand (Harrah's/The LINQ 역, MGM Grand 역)</li>");
    expect(modes).toContain("<li>Wynn/Encore – Allegiant Stadium</li>");
    expect(html).toContain("<h3>권하는 이동 방법</h3>");
    expect(unescape(body({}, "en"))).toContain("<h3>Suggested way</h3>");
  });

  it("lists under Shuttle only the pairs of the table, and the unlisted pairs under their own heading", () => {
    const groups = (lang: "ko" | "en") => {
      const html = unescape(body({}, lang));
      const modes = html.slice(html.indexOf('<dl class="mmodes">'), html.indexOf("</dl>"));
      return new Map([...modes.matchAll(/<dt>([^<]*)<\/dt><dd><ul>(.*?)<\/ul><\/dd>/g)].map((match) =>
        [match[1], [...match[2].matchAll(/<li>([^<]*)<\/li>/g)].map((li) => li[1])]));
    };
    const name = (id: string) => venueById(id)!.name;
    // Both orders: the legend writes a pair north first.
    const listed = (mode: string) => TRAVEL.filter((row) => row.mode === mode).flatMap((row) => [`${name(row.a)} – ${name(row.b)}`, `${name(row.b)} – ${name(row.a)}`]);
    for (const [lang, shuttle, unknown] of [["ko", "셔틀", "공식 앱에서 확인"], ["en", "Shuttle", "Check the official app"]] as const) {
      const legend = groups(lang);
      const shuttles = legend.get(shuttle) ?? [];
      expect(shuttles).toHaveLength(TRAVEL.filter((row) => row.mode === "shuttle").length);
      for (const pair of shuttles) expect(listed("shuttle"), pair).toContain(pair);
      expect(legend.get(unknown)).toEqual([
        "Wynn/Encore – Allegiant Stadium", "Venetian – Allegiant Stadium", "Caesars Forum – Allegiant Stadium", "Caesars Palace – Allegiant Stadium",
      ]);
      // The last heading of the legend.
      expect([...legend.keys()].at(-1)).toBe(unknown);
    }
  });

  it("carries the note, the monorail stations and the source under the map, and the note under the matrix", () => {
    const html = unescape(body());
    const caption = html.slice(html.indexOf("<figcaption>"), html.indexOf("</figcaption>"));
    expect(caption).toContain("약도입니다. 이동 시간과 이동 방법은 이 사이트의 추정이며 AWS의 자료가 아닙니다. 셔틀 노선과 시각은 공식 앱에서 확인하세요.");
    expect(caption).toContain("모노레일은 MGM Grand, Horseshoe/Paris, Flamingo/Caesars Palace, Harrah's/The LINQ, Convention Center 역을 지납니다.");
    expect(caption).toContain("© OpenStreetMap contributors");
    expect(html).toContain('<p class="meta">이동 시간과 이동 방법은 이 사이트의 추정이며 AWS의 자료가 아닙니다. 셔틀 노선과 시각은 공식 앱에서 확인하세요.</p>');
    const en = unescape(body({}, "en"));
    const enCaption = en.slice(en.indexOf("<figcaption>"), en.indexOf("</figcaption>"));
    expect(enCaption).toContain("A schematic map. Travel times and suggested ways are this site's estimates, not AWS data. Check shuttle routes and times in the official app.");
    expect(enCaption).toContain("The monorail stops at MGM Grand, Horseshoe/Paris, Flamingo/Caesars Palace, Harrah's/The LINQ and Convention Center.");
    expect(enCaption).toContain("© OpenStreetMap contributors");
    expect(en).toContain('<p class="meta">Travel times and suggested ways are this site\'s estimates, not AWS data. Check shuttle routes and times in the official app.</p>');
  });

  it("builds the sentence of the monorail stations from the list of stations", () => {
    expect(text("ko").mapMonorail(["A", "B"])).toBe("모노레일은 A, B 역을 지납니다.");
    expect(text("en").mapMonorail(["A", "B", "C"])).toBe("The monorail stops at A, B and C.");
    expect(text("en").mapMonorail(STATIONS.map((station) => station.name))).toBe(
      "The monorail stops at MGM Grand, Horseshoe/Paris, Flamingo/Caesars Palace, Harrah's/The LINQ and Convention Center.",
    );
  });

  it("draws the route view in place of the venue list", () => {
    const html = body({ view: "route" });
    expect(html).toContain("<svg");
    expect(html).not.toContain('class="vrow"');
    // Nothing is pinned in this browser-less render: the route view asks for pins.
    expect(html).toContain("담은 세션이 없습니다.");
  });
});

describe("VenueMapView", () => {
  const page = (lang: "ko" | "en", year: 2026 | 2025 = 2026) => renderToStaticMarkup(<VenueMapView lang={lang} year={year} />);

  it("heads the page in both languages with the official guidance and its link", () => {
    const ko = page("ko");
    expect(ko).toContain("<h1>행사장 지도와 동선</h1>");
    expect(ko).toContain("AWS는 행사장 사이 이동에 30~45분을 잡으라고 안내합니다. 셔틀과 모노레일은 배지가 있으면 무료이고, 실시간 셔틀 시각은 공식 앱에서 확인합니다.");
    expect(ko).toContain(">AWS 공식 안내</a>");
    const en = page("en");
    expect(en).toContain("<h1>Venue map and routes</h1>");
    expect(en).toContain("AWS advises allowing 30 to 45 minutes between venues. Shuttles and the monorail are free with a badge; live shuttle times are in the official app.");
    expect(en).toContain(">Official guidance</a>");
    const href = ko.match(/href="([^"]*)"[^>]*>AWS 공식 안내/)?.[1] ?? "";
    expect(href).toBe("https://aws.amazon.com/events/reinvent/know-before-you-go/");
    expect(outsideHref(href, AWS_HOSTS)).toBe(href);
  });

  it("draws the view switch in the page head", () => {
    const ko = page("ko");
    expect(ko).toContain('<button type="button" aria-pressed="true">행사장</button>');
    expect(ko).toContain('<button type="button" aria-pressed="false">내 동선</button>');
    const en = page("en");
    expect(en).toContain('<button type="button" aria-pressed="true">Venues</button>');
    expect(en).toContain('<button type="button" aria-pressed="false">My route</button>');
  });

  it("waits for the index before the map, then draws it", () => {
    expect(page("ko")).toContain(">불러오는 중</div>");
    hook.state = { status: "ready", data: INDEX } satisfies Loaded<IndexFile>;
    expect(page("ko")).toContain('aria-label="행사장 약도"');
  });

  it("points 2025 to the 2026 map", () => {
    const ko = page("ko", 2025);
    expect(ko).toContain("2025년은 온라인 영상으로 제공됩니다.");
    expect(ko).toContain('href="/ko/2026/map"');
    expect(ko).not.toContain("<svg");
    const en = page("en", 2025);
    expect(en).toContain("The 2025 sessions are online videos.");
    expect(en).toContain('href="/en/2026/map"');
  });

  it("uses the same keys and kinds of map text in both languages", () => {
    const ko = text("ko"), en = text("en");
    expect(en.mapSessions("1")).toBe("1 session");
    expect(ko.mapSessions("3")).toBe("3 세션");
    expect(en.mapVenueCount("1", null)).toBe("1 session during the event");
    expect(en.mapVenueCount("5", "Mon, Nov 30")).toBe("5 sessions on Mon, Nov 30");
  });
});
