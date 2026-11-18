import type { IndexSession, Slot } from "./types";

export function slot(date: string, start: string, end: string, venue: string | null = "venetian"): Slot {
  return { date, start, end, venue, room: null };
}

export function session(code: string, over: Partial<IndexSession> = {}): IndexSession {
  return {
    key: `2026-${code}`, code, title: `Title ${code}`, oneLine: `About ${code}`, type: "breakout-session", level: 300,
    topics: [], services: [], roles: [], industries: [], interests: [], times: [], speakers: [],
    video: null, hasDetail: false, newLaunch: false, ...over,
  };
}
