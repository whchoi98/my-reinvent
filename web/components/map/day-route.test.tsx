import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AgendaView } from "@/components/agenda/agenda";
import type { AgendaDay, AgendaItem } from "@/lib/agenda";
import type { Loaded } from "@/lib/data";
import { session, slot } from "@/lib/fixtures";
import { makeLabels } from "@/lib/labels";
import { listHref } from "@/lib/links";
import { EMPTY_PREFS, type Prefs } from "@/lib/recommend";
import { dayRoute } from "@/lib/route";
import { MAP_HOSTS, outsideHref } from "@/lib/safe-url";
import { text } from "@/lib/text";
import type { IndexFile, Slot } from "@/lib/types";
import { MAP_SIZE, VENUES, mapWalkHref, project, venueById } from "@/lib/venues";

import {
  type Badge, RouteBadges, RouteEmpty, RouteLegs, RoutePanel, badgeAt, badgeText, legLines, routeBadges, stopNumbers, stopRuns,
} from "./day-route";
import { type Box, StripMap, countRoom, labelBoxes, markerBoxes, textWidth, venueCountSpot } from "./strip-map";
import { type MapQuery, MapBody, parseMapQuery, toMapSearch, venueFromRoute } from "./venue-map";

vi.mock("next/link", () => ({ default: ({ href, children, prefetch: _, ...rest }: { href: string; prefetch?: boolean; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

// The index and the visitor's stored choices are the inputs of both screens; the test decides them.
const hook = vi.hoisted(() => ({ state: { status: "loading" } as unknown }));
vi.mock("@/lib/data", async (original) => ({
  ...(await original<typeof import("@/lib/data")>()),
  useLoad: () => ({ state: hook.state, retry: () => {} }),
}));
const stored = vi.hoisted(() => ({ pins: new Set<string>(), prefs: null as Prefs | null, fill: false }));
vi.mock("@/lib/use-stored", () => ({
  usePins: () => ({ pins: stored.pins, toggle: () => {} }),
  usePrefs: () => [stored.prefs, () => {}],
  useFill: () => [stored.fill, () => {}],
}));

const at = (date: string, start: string, end: string, venue: string | null, room: string | null = null): Slot => ({ ...slot(date, start, end, venue), room });
function item(code: string, when: Slot, pinned = true): AgendaItem {
  return { session: session(code, { times: [when] }), slot: when, pinned, travelMin: 0 };
}

// Venetian, then MGM Grand with too little time, back to Venetian, a session without a venue, one at various places.
const TUESDAY: AgendaDay = {
  date: "2026-12-01",
  items: [
    item("A1", at("2026-12-01", "09:00", "10:00", "venetian", "Venetian | Level 2 | Lando 4201")),
    item("A2", at("2026-12-01", "10:25", "11:25", "mgm-grand", "TAP Sports Bar (located in MGM Grand)")),
    item("A3", at("2026-12-01", "13:00", "14:00", "venetian")),
    item("A4", at("2026-12-01", "14:30", "15:00", null)),
    item("A5", at("2026-12-01", "15:30", "16:00", "various-locations")),
  ],
};
// The second session starts before the first one ends.
const OVERLAP: AgendaDay = {
  date: "2026-12-03",
  items: [item("B1", at("2026-12-03", "09:00", "10:30", "venetian")), item("B2", at("2026-12-03", "10:00", "11:00", "caesars-forum"))],
};
const FACETS: IndexFile["facets"] = {
  topic: [], service: [], role: [], industry: [], interest: [], type: [], level: [],
  venue: [...VENUES.map((venue) => ({ id: venue.id, label: venue.name })), { id: "various-locations", label: "여러 장소" }],
  day: [{ id: "2026-11-30", label: "11월 30일 (월)" }, { id: "2026-12-01", label: "12월 1일 (화)" }, { id: "2026-12-02", label: "12월 2일 (수)" }],
};
const label = makeLabels(FACETS);
const unescape = (value: string) => value.replaceAll("&amp;", "&").replaceAll("&#x27;", "'");

const panel = (day: AgendaDay, lang: "ko" | "en" = "ko", conflicts = 0) =>
  unescape(renderToStaticMarkup(<RoutePanel route={dayRoute(day)} conflicts={conflicts} dayLabel="Tuesday" label={label} lang={lang} t={text(lang)} />));
const strip = (html: string) => html.replace(/<[^>]+>/g, "");

describe("RoutePanel", () => {
  it("sums up the day in one line in both languages", () => {
    expect(panel(TUESDAY)).toContain("행사장 이동 2번, 이동 시간 약 70분, 빠듯한 이동 1번");
    expect(panel(TUESDAY, "en")).toContain("2 venue changes, about 70 minutes of travel, 1 tight");
    const one: AgendaDay = { date: "2026-12-01", items: TUESDAY.items.slice(1, 3) };
    expect(panel(one, "en")).toContain("1 venue change, about 35 minutes of travel, 0 tight</p>");
  });

  it("says in the summary how many stops without a fixed venue the travel figures leave out", () => {
    // A4 has no venue and A5 is at various locations.
    expect(panel(TUESDAY)).toContain('<p class="meta">행사장 이동 2번, 이동 시간 약 70분, 빠듯한 이동 1번. 장소가 정해지지 않은 정류 2개는 이동 계산에서 뺐습니다.</p>');
    expect(panel(TUESDAY, "en")).toContain(
      '<p class="meta">2 venue changes, about 70 minutes of travel, 1 tight. 2 stops without a fixed venue are left out of the travel figures.</p>',
    );
    const single: AgendaDay = { date: "2026-12-01", items: TUESDAY.items.slice(0, 4) };
    expect(panel(single)).toContain("장소가 정해지지 않은 정류 1개는 이동 계산에서 뺐습니다.");
    expect(panel(single, "en")).toContain("1 tight. 1 stop without a fixed venue is left out of the travel figures.</p>");
    // Every stop at a known venue: no such sentence.
    const placed: AgendaDay = { date: "2026-12-01", items: TUESDAY.items.slice(0, 3) };
    expect(panel(placed)).toContain("빠듯한 이동 1번</p>");
    expect(panel(placed)).not.toContain("장소가 정해지지 않은");
  });

  it("names the saved sessions that did not fit under the summary, with a link to the agenda", () => {
    const ko = panel(TUESDAY, "ko", 2);
    expect(ko).toContain('<p class="meta">넣지 못한 담은 세션 2개는 <a href="/ko/2026/agenda">내 일정</a>에서 확인하세요.</p>');
    // Right under the summary, over the rule.
    expect(ko.indexOf("넣지 못한")).toBeGreaterThan(ko.indexOf("행사장 이동 2번"));
    expect(ko.indexOf("넣지 못한")).toBeLessThan(ko.indexOf("이동에 쓸 수 있는 시간이"));
    const en = panel(TUESDAY, "en", 2);
    expect(en).toContain('<p class="meta">2 saved sessions did not fit; see <a href="/en/2026/agenda">My agenda</a>.</p>');
    expect(strip(panel(TUESDAY, "en", 1))).toContain("1 saved session did not fit; see My agenda.");
    expect(strip(panel(TUESDAY, "ko", 1))).toContain("넣지 못한 담은 세션 1개는 내 일정에서 확인하세요.");
    expect(panel(TUESDAY)).not.toContain("넣지 못한");
    expect(panel(TUESDAY, "en")).not.toContain("did not fit");
    // A day without stops still says it.
    const empty = unescape(renderToStaticMarkup(<RoutePanel route={null} conflicts={3} dayLabel="Mon" label={label} lang="ko" t={text("ko")} />));
    expect(strip(empty)).toContain("넣지 못한 담은 세션 3개는 내 일정에서 확인하세요.");
  });

  it("marks each stop as saved or recommended with the labels of the agenda page", () => {
    const mixed: AgendaDay = {
      date: "2026-12-01",
      items: [item("M1", at("2026-12-01", "09:00", "10:00", "venetian")), item("M2", at("2026-12-01", "11:00", "12:00", "venetian"), false)],
    };
    const stops = (html: string) => [...html.matchAll(/<div class="rstop">(.*?)<\/div><\/div>/g)].map((match) => match[1]);
    const [mine, pick] = stops(panel(mixed));
    expect(mine).toContain('<span class="badge mine">담음</span>');
    expect(pick).toContain('<span class="badge">추천</span>');
    const [mineEn, pickEn] = stops(panel(mixed, "en"));
    expect(mineEn).toContain('<span class="badge mine">Saved</span>');
    expect(pickEn).toContain('<span class="badge">Pick</span>');
    // The same words as the agenda page.
    expect([text("ko").badgeMine, text("ko").badgePick, text("en").badgeMine, text("en").badgePick]).toEqual(["담음", "추천", "Saved", "Pick"]);
  });

  it("states under the summary when a leg counts as tight, with the numbers of route.ts", () => {
    expect(panel(TUESDAY)).toContain(
      '뺐습니다.</p><p class="meta">이동에 쓸 수 있는 시간이 30분(AWS 안내의 아래쪽 값)보다 짧거나 추정 이동 시간에 10분을 더한 것보다 짧으면 빠듯함으로 표시합니다.</p>',
    );
    expect(panel(TUESDAY, "en")).toContain(
      "travel figures.</p><p class=\"meta\">A leg is marked tight when the time between sessions is under 30 minutes (the low end of the AWS advice) or under the estimated travel time plus 10 minutes.</p>",
    );
    expect(text("ko").routeRule(45, 5)).toBe("이동에 쓸 수 있는 시간이 45분(AWS 안내의 아래쪽 값)보다 짧거나 추정 이동 시간에 5분을 더한 것보다 짧으면 빠듯함으로 표시합니다.");
    expect(text("en").routeRule(45, 5)).toBe(
      "A leg is marked tight when the time between sessions is under 45 minutes (the low end of the AWS advice) or under the estimated travel time plus 5 minutes.",
    );
  });

  it("writes the Korean particle after each venue name by its last sound", () => {
    const ko = text("ko");
    const table: [string, string][] = [
      ["Wynn/Encore", "Wynn/Encore로"], ["Venetian", "Venetian으로"], ["Caesars Forum", "Caesars Forum으로"],
      ["Caesars Palace", "Caesars Palace로"], ["MGM Grand", "MGM Grand로"], ["Allegiant Stadium", "Allegiant Stadium으로"],
    ];
    expect(table.map(([name]) => name)).toEqual(VENUES.map((venue) => venue.name));
    for (const [name, to] of table) expect(ko.routeFromTo("Venetian", name)).toBe(`Venetian에서 ${to}`);
  });

  it("lists the stops in order with the time, the code and title linked to the session, the venue and the room", () => {
    const html = panel(TUESDAY);
    const stops = [...html.matchAll(/<div class="rstop">(.*?)<\/div><\/div>/g)].map((match) => match[1]);
    expect(stops).toHaveLength(5);
    expect(stops[0]).toContain('<span class="rnum">1</span>');
    expect(stops[0]).toContain(">09:00 – 10:00</time>");
    expect(stops[0]).toContain('<a href="/ko/2026/sessions/2026-A1"><span class="mono">A1</span> Title A1</a>');
    // A room that starts with the venue's name stands alone; another one follows the name.
    expect(stops[0]).toContain('<p class="rplace">Venetian | Level 2 | Lando 4201</p>');
    expect(stops[1]).toContain('<p class="rplace">MGM Grand<small>TAP Sports Bar (located in MGM Grand)</small></p>');
    expect(stops[2]).toContain('<p class="rplace">Venetian</p>');
    expect(stops[3]).toContain('<p class="rplace">장소 정보 없음</p>');
    // A venue the map does not know keeps the name the session list gives it.
    expect(stops[4]).toContain('<p class="rplace">여러 장소</p>');
    expect(panel(TUESDAY, "en")).toContain('<p class="rplace">Venue not listed</p>');
    expect(panel(TUESDAY, "en")).toContain('<a href="/en/2026/sessions/2026-A2">');
  });

  it("puts a leg row between two stops at different venues, with the free and the needed time, the way and the link", () => {
    const rows = (html: string) => [...html.matchAll(/<p class="rleg[^"]*">(.*?)<\/p>/g)].map((match) => match[1].replace(/<a [^>]*>(.*?)<\/a>/, "[$1]"));
    const html = panel(TUESDAY);
    // The link is one more part of the row, after the same separator as the others.
    expect(rows(html)).toEqual([
      '<span class="rtag">빠듯함</span> Venetian에서 MGM Grand로 · 여유 25분, 필요 약 35분 · 모노레일과 걷기, 또는 셔틀 · [Google 지도에서 길 보기]',
      "MGM Grand에서 Venetian으로 · 여유 95분, 필요 약 35분 · 모노레일과 걷기, 또는 셔틀 · [Google 지도에서 길 보기]",
    ]);
    // The leg row sits in the list item of the stop it leads to.
    expect(html.indexOf("Venetian에서 MGM Grand로")).toBeGreaterThan(html.indexOf("Title A1"));
    expect(html.indexOf("Venetian에서 MGM Grand로")).toBeLessThan(html.indexOf("Title A2"));
    expect(rows(panel(TUESDAY, "en"))).toEqual([
      '<span class="rtag">Tight</span> Venetian to MGM Grand · 25 min free, about 35 min needed · Monorail and a walk, or shuttle · [See the way in Google Maps]',
      "MGM Grand to Venetian · 95 min free, about 35 min needed · Monorail and a walk, or shuttle · [See the way in Google Maps]",
    ]);
  });

  it("points to the official app, not to a shuttle, for a leg the table does not list", () => {
    const stadium: AgendaDay = {
      date: "2026-12-01",
      items: [item("D1", at("2026-12-01", "09:00", "10:00", "venetian")), item("D2", at("2026-12-01", "12:00", "13:00", "allegiant-stadium"))],
    };
    expect(panel(stadium)).toContain("Venetian에서 Allegiant Stadium으로 · 여유 120분, 필요 약 45분 · 공식 앱에서 확인 · ");
    expect(panel(stadium, "en")).toContain("Venetian to Allegiant Stadium · 120 min free, about 45 min needed · Check the official app · ");
    expect(panel(stadium)).not.toContain("셔틀");
  });

  it("marks a tight leg with a visible word, not with colour alone", () => {
    const html = panel(TUESDAY);
    expect(html.match(/<p class="rleg tight">/g)).toHaveLength(1);
    expect(html.match(/<span class="rtag">빠듯함<\/span>/g)).toHaveLength(1);
  });

  it("says how much two stops overlap in place of the free time", () => {
    expect(panel(OVERLAP)).toContain('<span class="rtag">빠듯함</span> Venetian에서 Caesars Forum으로 · 겹침 30분, 필요 약 15분 · 걷기');
    expect(panel(OVERLAP, "en")).toContain('<span class="rtag">Tight</span> Venetian to Caesars Forum · overlaps by 30 min, about 15 min needed · Walk');
  });

  it("links each leg to the walking way in Google Maps, through the allow list, in a new tab", () => {
    const html = panel(TUESDAY);
    const links = [...html.matchAll(/<a href="([^"]*)" target="_blank" rel="noopener noreferrer">Google 지도에서 길 보기<\/a>/g)].map((match) => match[1]);
    const venetian = venueById("venetian")!, mgm = venueById("mgm-grand")!;
    expect(links).toEqual([mapWalkHref(venetian, mgm), mapWalkHref(mgm, venetian)]);
    for (const link of links) expect(outsideHref(link, MAP_HOSTS)).toBe(link);
    expect(panel(TUESDAY, "en")).toContain('rel="noopener noreferrer">See the way in Google Maps</a>');
  });

  it("says in one line when the day has no stops", () => {
    const html = renderToStaticMarkup(<RoutePanel route={null} conflicts={0} dayLabel="11월 30일 (월)" label={label} lang="ko" t={text("ko")} />);
    expect(html).toContain("<h2 id=\"mroute-h\">11월 30일 (월)</h2>");
    expect(html).toContain("이 날짜에는 담은 일정이 없습니다.");
    expect(html).not.toContain("rlist");
    expect(renderToStaticMarkup(<RoutePanel route={null} conflicts={0} dayLabel="Mon" label={label} lang="en" t={text("en")} />)).toContain("Nothing in your agenda on this day.");
  });
});

describe("RouteEmpty", () => {
  it("asks for saved sessions or preferences in the site's own words and links to the session list", () => {
    const ko = renderToStaticMarkup(<RouteEmpty lang="ko" t={text("ko")} />);
    expect(ko).toContain("담은 세션이 없습니다. 세션 목록에서 세션을 담거나 맞춤 설정을 하면 동선이 그려집니다.");
    expect(ko).toContain(`href="${listHref("ko", 2026)}"`);
    expect(ko).toContain(">세션 찾기</a>");
    const en = renderToStaticMarkup(<RouteEmpty lang="en" t={text("en")} />);
    expect(en).toContain("No saved sessions yet. Save sessions in the list, or set your preferences, to see your route.");
    expect(en).toContain(`href="${listHref("en", 2026)}"`);
    // The buttons of the English site say Save and Saved.
    expect(en.toLowerCase()).not.toContain("pin");
  });
});

describe("route on the map", () => {
  const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  const legsSvg = (day: AgendaDay) => renderToStaticMarkup(<svg><RouteLegs route={dayRoute(day)} t={text("ko")} /></svg>);

  it("puts the order numbers of the stops at each venue in one badge", () => {
    expect(routeBadges(dayRoute(TUESDAY)).map((badge) => [badge.id, badge.label])).toEqual([["venetian", "1, 3"], ["mgm-grand", "2"]]);
    const html = renderToStaticMarkup(<svg><RouteBadges route={dayRoute(TUESDAY)} /></svg>);
    expect(html).toContain('<g aria-hidden="true">');
    expect(html.match(/<g class="vm-badge">/g)).toHaveLength(2);
    expect(html).toContain(">1, 3</text>");
  });

  it("draws one line with an arrowhead per leg, the tight one dashed and thicker with a title", () => {
    const html = legsSvg(TUESDAY);
    expect(html).toContain('<g class="vm-route" aria-hidden="true">');
    expect(html.match(/<line /g)).toHaveLength(2);
    expect(html.match(/<path d="M[^"]*Z"/g)).toHaveLength(2);
    expect(html.match(/<g class="vm-leg tight">/g)).toHaveLength(1);
    expect(html.match(/<g class="vm-leg">/g)).toHaveLength(1);
    expect(html).toContain('<g class="vm-leg tight"><title>빠듯함: Venetian에서 MGM Grand로</title><line ');
  });

  it("keeps two legs between the same venues in opposite directions apart, ending outside the marks", () => {
    const [there, back] = legLines(dayRoute(TUESDAY));
    expect([there.from.id, there.to.id, back.from.id, back.to.id]).toEqual(["venetian", "mgm-grand", "mgm-grand", "venetian"]);
    // Parallel, on either side of the line between the two centres.
    const a = project(36.1217, -115.1693), b = project(36.1046, -115.165);
    const side = (p: { x: number; y: number }) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    expect(Math.sign(side(there.start))).toBe(-Math.sign(side(back.start)));
    const apart = Math.abs(side(there.start) - side(back.start)) / Math.hypot(b.x - a.x, b.y - a.y);
    expect(apart).toBeGreaterThanOrEqual(4);
    for (const line of [there, back]) {
      for (const venue of [line.from, line.to]) {
        const centre = project(venue.lat, venue.lon);
        for (const point of [line.start, ...line.head]) expect(Math.hypot(point.x - centre.x, point.y - centre.y)).toBeGreaterThan(13.5);
      }
    }
    // A leg without its opposite runs on the line between the centres.
    const [alone] = legLines(dayRoute(OVERLAP));
    const p = project(36.1217, -115.1693), q = project(36.119, -115.1662);
    expect(Math.abs((q.x - p.x) * (alone.start.y - p.y) - (q.y - p.y) * (alone.start.x - p.x))).toBeLessThan(1e-6);
  });

  it("draws a leg once per direction, tight when any of its legs is", () => {
    const zigzag: AgendaDay = {
      date: "2026-12-01",
      items: [
        item("C1", at("2026-12-01", "09:00", "10:00", "venetian")),
        item("C2", at("2026-12-01", "10:05", "11:00", "caesars-forum")),
        item("C3", at("2026-12-01", "12:00", "13:00", "venetian")),
        item("C4", at("2026-12-01", "14:00", "15:00", "caesars-forum")),
      ],
    };
    const lines = legLines(dayRoute(zigzag));
    expect(lines.map((line) => [line.from.id, line.to.id, line.tight])).toEqual([["venetian", "caesars-forum", true], ["caesars-forum", "venetian", false]]);
  });

  const expectClear = (badges: Badge[], lang: "ko" | "en", what: string) => {
    for (const badge of badges) {
      const name = `${what}: ${badge.id} "${badge.label}"`;
      for (const other of labelBoxes(lang)) if (other.id !== `venue:${badge.id}`) expect(overlap(badge.box, other), `${name} / ${other.id}`).toBe(false);
      for (const mark of markerBoxes()) expect(overlap(badge.box, mark), `${name} / marker ${mark.id}`).toBe(false);
      for (const another of badges) if (another !== badge) expect(overlap(badge.box, another.box), name).toBe(false);
      expect(badge.box.left, name).toBeGreaterThanOrEqual(0);
      expect(badge.box.right, name).toBeLessThanOrEqual(MAP_SIZE.width);
      expect(badge.box.bottom, name).toBeLessThanOrEqual(MAP_SIZE.height);
      // Under the venue's own name: below the descenders of its 13 px letters, 15 units over the count line.
      expect(badge.box.top, name).toBeGreaterThan(venueCountSpot(badge.id).y - 15 + 0.25 * 13);
    }
  };
  const hour = (h: number) => String(h).padStart(2, "0");
  // Six stops at one venue: in a row, or every other stop with another venue between them.
  const sixAt = (id: string, between: string | null): AgendaDay => {
    const venues = between ? Array.from({ length: 11 }, (_, i) => (i % 2 === 0 ? id : between)) : Array.from({ length: 6 }, () => id);
    return { date: "2026-12-01", items: venues.map((venue, i) => item(`S${i}`, at("2026-12-01", `${hour(7 + i)}:00`, `${hour(7 + i)}:30`, venue))) };
  };

  for (const lang of ["ko", "en"] as const) {
    it(`keeps a badge of three numbers clear of the other names and marks, inside the map (${lang})`, () => {
      expectClear(VENUES.map((venue) => badgeAt(venue.id, "1, 3, 5")), lang, "three numbers");
    });

    it(`keeps the badges of a day with six stops at one venue clear, for each venue in turn (${lang})`, () => {
      VENUES.forEach((venue, i) => {
        const between = VENUES[(i + 1) % VENUES.length];
        const inRow = routeBadges(dayRoute(sixAt(venue.id, null)));
        expect(inRow.map((badge) => badge.label)).toEqual(["1–6"]);
        expectClear(inRow, lang, `six in a row at ${venue.id}`);
        const apart = routeBadges(dayRoute(sixAt(venue.id, between.id)));
        expect(apart.map((badge) => [badge.id, badge.label])).toEqual([[venue.id, "1…11"], [between.id, "2…10"]]);
        expectClear(apart, lang, `six apart at ${venue.id}`);
      });
    });
  }

  it("joins runs of consecutive numbers with an en dash and keeps the other numbers apart", () => {
    const cases: [number[], string][] = [
      [[1], "1"], [[1, 3], "1, 3"], [[1, 2], "1–2"], [[1, 2, 3, 4], "1–4"], [[1, 2, 3, 5], "1–3, 5"], [[2, 4, 6], "2, 4, 6"],
      [[1, 3, 4, 5, 7], "1, 3–5, 7"], [[1, 2, 3, 4, 5, 6, 7, 8, 9], "1–9"], [[9, 10, 11], "9–11"], [[1, 3, 5, 7, 9, 11], "1, 3, 5, 7, 9, 11"],
    ];
    for (const [numbers, runs] of cases) expect(stopRuns(numbers), numbers.join(",")).toBe(runs);
  });

  it("writes the first and the last number when the runs are wider than the room under a name", () => {
    expect(badgeText([1, 3, 4, 5, 7])).toBe("1, 3–5, 7");
    expect(badgeText([2, 4, 6])).toBe("2, 4, 6");
    expect(badgeText([1, 3, 5, 7])).toBe("1…7");
    expect(badgeText([1, 3, 5, 7, 9, 11])).toBe("1…11");
    expect(badgeText([2, 4, 6, 8, 10, 12])).toBe("2…12");
    for (const numbers of [[1], [1, 3, 4, 5, 7], [1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 3, 5, 7, 9, 11], [10, 12, 14]]) {
      const box = badgeAt("venetian", badgeText(numbers)).box;
      expect(box.right - box.left, numbers.join(",")).toBeLessThanOrEqual(countRoom());
    }
  });

  it("assumes no badge text narrower than Chromium draws it in bold Pretendard", () => {
    // [text, width measured at 12 px, weight 700 (getComputedTextLength)]. A lone digit can be drawn up to
    // 0.4 wider than assumed; the padding of the badge takes that.
    const measured: [string, number][] = [
      ["1, 3", 19], ["1–4", 20], ["1–3, 5", 32], ["2, 4, 6", 36], ["1, 3, 5", 32], ["1, 3–5, 7", 46], ["1…9", 24], ["1…11", 27], ["10…12", 37],
    ];
    for (const [value, width] of measured) expect(textWidth(value, 12), value).toBeGreaterThanOrEqual(width);
  });
});

// Pinned sessions over two days, with room to travel, and one that a preference recommends.
const SESSIONS = [
  session("P1", { times: [at("2026-12-01", "09:00", "10:00", "venetian")] }),
  session("P2", { times: [at("2026-12-01", "11:00", "12:00", "mgm-grand")] }),
  session("P3", { times: [at("2026-12-02", "10:00", "11:00", "caesars-forum")] }),
  session("R1", { times: [at("2026-12-01", "14:00", "15:00", "mgm-grand")], topics: ["ai"] }),
];
const INDEX: IndexFile = { year: 2026, lang: "ko", generatedAt: "2026-11-19T00:00:00+00:00", sessions: SESSIONS, facets: FACETS };
const NONE: MapQuery = { view: "venues", day: "", venue: "" };
const body = (query: Partial<MapQuery> = {}, lang: "ko" | "en" = "ko") =>
  unescape(renderToStaticMarkup(<MapBody index={INDEX} query={{ ...NONE, ...query }} onChange={() => {}} lang={lang} />));
const svgOf = (html: string) => html.slice(html.indexOf("<svg"), html.indexOf("</svg>") + 6);
const chips = (html: string) => [...html.matchAll(/<button type="button" class="chip" aria-pressed="(true|false)">([^<]*)<\/button>/g)].map((match) => [match[2], match[1]]);

beforeEach(() => {
  hook.state = { status: "loading" };
  stored.pins = new Set(["2026-P1", "2026-P2", "2026-P3"]);
  stored.prefs = EMPTY_PREFS;
  stored.fill = false;
});

describe("MapBody in the route view", () => {
  it("shows the first day of the agenda when no day is chosen, with day chips but no chip for the whole week", () => {
    const html = body({ view: "route" });
    expect(chips(html)).toEqual([
      ["11월 29일 (일)", "false"], ["11월 30일 (월)", "false"], ["12월 1일 (화)", "true"],
      ["12월 2일 (수)", "false"], ["12월 3일 (목)", "false"], ["12월 4일 (금)", "false"],
    ]);
    expect(html).toContain('<h2 id="mroute-h">12월 1일 (화)</h2>');
    expect(html).toContain("Venetian에서 MGM Grand로 · 여유 60분, 필요 약 35분 · 모노레일과 걷기, 또는 셔틀");
    expect(html).not.toContain('class="vrow"');
  });

  it("draws the legs under the venues and the badges over them, without the session counts", () => {
    const svg = svgOf(body({ view: "route" }));
    const firstVenue = svg.indexOf('role="button"');
    expect(svg.indexOf('class="vm-route"')).toBeGreaterThan(svg.indexOf('class="vm-strip"'));
    expect(svg.indexOf('class="vm-route"')).toBeLessThan(svg.indexOf('class="vm-rail"'));
    expect(svg.indexOf('class="vm-route"')).toBeLessThan(firstVenue);
    expect(svg.indexOf('class="vm-badge"')).toBeGreaterThan(svg.lastIndexOf('role="button"'));
    expect(svg).not.toContain("세션");
    expect(svg).not.toContain('class="vm-dot"');
  });

  it("shows the chosen day, and one line for a day without stops", () => {
    const wednesday = body({ view: "route", day: "2026-12-02" });
    expect(wednesday).toContain("Title P3");
    expect(wednesday).not.toContain("Title P1");
    expect(wednesday).toContain("행사장 이동 0번, 이동 시간 약 0분, 빠듯한 이동 0번");
    const monday = body({ view: "route", day: "2026-11-30" });
    expect(monday).toContain("이 날짜에는 담은 일정이 없습니다.");
    expect(chips(monday).filter(([, pressed]) => pressed === "true")).toEqual([["11월 30일 (월)", "true"]]);
    expect(svgOf(monday)).not.toContain('class="vm-route"');
  });

  it("asks for pins when the agenda is empty", () => {
    stored.pins = new Set();
    const html = body({ view: "route" });
    expect(html).toContain("담은 세션이 없습니다. 세션 목록에서 세션을 담거나 맞춤 설정을 하면 동선이 그려집니다.");
    expect(html).toContain(`href="${listHref("ko", 2026)}"`);
    expect(chips(html)).toHaveLength(6);
  });

  it("follows the fill setting, as the agenda does", () => {
    stored.prefs = { ...EMPTY_PREFS, topics: ["ai"] };
    expect(body({ view: "route" })).not.toContain("Title R1");
    stored.fill = true;
    const filled = body({ view: "route" });
    expect(filled).toContain("Title R1");
    expect(filled).toContain("행사장 이동 1번");
  });

  it("marks the recommended stops apart from the saved ones, as the agenda does", () => {
    stored.prefs = { ...EMPTY_PREFS, topics: ["ai"] };
    stored.fill = true;
    const html = body({ view: "route", day: "2026-12-01" });
    const stops = [...html.matchAll(/<div class="rstop">(.*?)<\/div><\/div>/g)].map((match) => match[1]);
    expect(stops.map((stop) => [stop.match(/Title (\w+)/)?.[1], stop.match(/<span class="badge[^"]*">([^<]*)<\/span>/)?.[1]])).toEqual([
      ["P1", "담음"], ["P2", "담음"], ["R1", "추천"],
    ]);
  });

  it("names the saved sessions of the agenda that did not fit, with a link to the agenda", () => {
    // P4 overlaps P1 and has no other time: the agenda leaves it out, as the agenda page says.
    const index: IndexFile = { ...INDEX, sessions: [...SESSIONS, session("P4", { times: [at("2026-12-01", "09:30", "10:30", "venetian")] })] };
    stored.pins = new Set(["2026-P1", "2026-P2", "2026-P3", "2026-P4"]);
    const render = (lang: "ko" | "en") =>
      unescape(renderToStaticMarkup(<MapBody index={index} query={{ ...NONE, view: "route" }} onChange={() => {}} lang={lang} />));
    expect(render("ko")).toContain('넣지 못한 담은 세션 1개는 <a href="/ko/2026/agenda">내 일정</a>에서 확인하세요.');
    expect(render("en")).toContain('1 saved session did not fit; see <a href="/en/2026/agenda">My agenda</a>.');
    expect(body({ view: "route" })).not.toContain("넣지 못한");
  });

  it("makes the venues of the route view buttons, not toggles, named with their stops", () => {
    const groups = (html: string) => [...svgOf(html).matchAll(/<g [^>]*role="button"[^>]*>/g)].map((match) => match[0]);
    const name = (group: string) => group.match(/aria-label="([^"]*)"/)?.[1];
    for (const lang of ["ko", "en"] as const) {
      const route = groups(body({ view: "route", day: "2026-12-01" }, lang));
      expect(route).toHaveLength(6);
      for (const group of route) expect(group).not.toContain("aria-pressed");
      const stops = lang === "ko" ? ["Venetian, 정류 1번", "MGM Grand, 정류 2번"] : ["Venetian, stop 1", "MGM Grand, stop 2"];
      expect(route.map(name)).toEqual(["Wynn/Encore", stops[0], "Caesars Forum", "Caesars Palace", stops[1], "Allegiant Stadium"]);
      // A day without stops: the plain names, still no toggles.
      const none = groups(body({ view: "route", day: "2026-11-30" }, lang));
      expect(none.map(name)).toEqual(VENUES.map((venue) => venue.name));
      for (const group of none) expect(group).not.toContain("aria-pressed");
    }
    // The venue view keeps its toggles.
    expect(groups(body()).every((group) => group.includes('aria-pressed="false"'))).toBe(true);
  });

  it("names the stops of a venue in words in both languages", () => {
    const ko = text("ko"), en = text("en");
    expect([ko.routeVenueStops([2]), ko.routeVenueStops([1, 3]), ko.routeVenueStops([1, 3, 5])]).toEqual(["정류 2번", "정류 1번과 3번", "정류 1번, 3번과 5번"]);
    expect([en.routeVenueStops([2]), en.routeVenueStops([1, 3]), en.routeVenueStops([1, 3, 5])]).toEqual(["stop 2", "stops 1 and 3", "stops 1, 3 and 5"]);
    const map = (lang: "ko" | "en") =>
      unescape(renderToStaticMarkup(<StripMap lang={lang} selected={null} stops={stopNumbers(dayRoute(TUESDAY))} onSelect={() => {}} />));
    expect(map("ko")).toContain('aria-label="Venetian, 정류 1번과 3번"');
    expect(map("en")).toContain('aria-label="Venetian, stops 1 and 3"');
    expect(map("en")).toContain('aria-label="MGM Grand, stop 2"');
  });

  it("opens the venue view on the day of the route when a venue on the map is pressed", () => {
    const next = venueFromRoute({ view: "route", day: "", venue: "" }, "venetian", "2026-12-01");
    expect(parseMapQuery(toMapSearch(next))).toEqual({ view: "venues", day: "2026-12-01", venue: "venetian" });
    // An empty agenda has no day to carry: the venue view then shows the whole week.
    expect(parseMapQuery(toMapSearch(venueFromRoute({ view: "route", day: "", venue: "mgm-grand" }, "venetian", "")))).toEqual({ view: "venues", day: "", venue: "venetian" });
  });

  it("leaves the venue view as it was", () => {
    const html = body();
    expect(html.match(/class="vrow"/g)).toHaveLength(6);
    expect(html).toContain('<button type="button" class="chip" aria-pressed="true">전체</button>');
    expect(html).not.toContain("vm-route");
    expect(html).not.toContain("vm-badge");
  });
});

describe("agenda page", () => {
  const page = (lang: "ko" | "en") => unescape(renderToStaticMarkup(<AgendaView lang={lang} year={2026} />));

  it("links each day to its route on the map", () => {
    hook.state = { status: "ready", data: INDEX } satisfies Loaded<IndexFile>;
    const ko = page("ko");
    const links = [...ko.matchAll(/<a href="([^"]*)">지도에서 동선 보기<\/a>/g)].map((match) => match[1]);
    expect(links).toEqual(["/ko/2026/map?view=route&day=2026-12-01", "/ko/2026/map?view=route&day=2026-12-02"]);
    expect(parseMapQuery(links[0].slice(links[0].indexOf("?")))).toEqual({ view: "route", day: "2026-12-01", venue: "" });
    expect(page("en")).toContain('<a href="/en/2026/map?view=route&day=2026-12-01">See the route on the map</a>');
  });

  it("shows the same days and sessions as the route view", () => {
    hook.state = { status: "ready", data: INDEX } satisfies Loaded<IndexFile>;
    stored.prefs = { ...EMPTY_PREFS, topics: ["ai"] };
    stored.fill = true;
    const agenda = page("ko");
    const route = body({ view: "route", day: "2026-12-01" });
    for (const code of ["P1", "P2", "R1"]) {
      expect(agenda).toContain(`Title ${code}`);
      expect(route).toContain(`Title ${code}`);
    }
  });
});
