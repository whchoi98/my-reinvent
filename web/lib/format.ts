import type { Lang } from "./site";

const WEEKDAYS: Record<Lang, string[]> = {
  ko: ["일", "월", "화", "수", "목", "금", "토"],
  en: ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"],
};
const MONTHS_UPPER = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 86_400_000;

export const pad = (value: number): string => String(value).padStart(2, "0");

/** "1:02:05" or "09:45". */
export function clock(sec: number): string {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? `${h}:${pad(m)}` : pad(m)) + `:${pad(s)}`;
}

export function dateParts(iso: string): { y: number; m: number; d: number; wd: number } {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d, wd: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

export function weekday(iso: string, lang: Lang): string {
  return WEEKDAYS[lang][dateParts(iso).wd];
}

export function monthName(month: number, lang: Lang): string {
  return lang === "ko" ? `${month}월` : MONTHS_UPPER[month - 1];
}

/** A month id such as "2025-12" as a chip label: "12월" or "Dec". */
export function monthLabel(id: string, lang: Lang): string {
  const month = Number(id.slice(5, 7));
  return lang === "ko" ? `${month}월` : MONTHS[month - 1];
}

export function monthDay(iso: string): string {
  const { m, d } = dateParts(iso);
  return `${pad(m)}.${pad(d)}`;
}

export function shortDate(iso: string, lang: Lang): string {
  const { m, d } = dateParts(iso);
  return lang === "ko" ? `${m}.${pad(d)} (${weekday(iso, lang)})` : `${weekday(iso, lang)} ${MONTHS_UPPER[m - 1]} ${d}`;
}

export function longDate(iso: string, lang: Lang): string {
  const { y, m, d } = dateParts(iso);
  return lang === "ko" ? `${y}년 ${m}월 ${d}일` : `${MONTHS[m - 1]} ${d}, ${y}`;
}

/** The month and day as longDate writes them, without the year. */
export function longMonthDay(iso: string, lang: Lang): string {
  const { m, d } = dateParts(iso);
  return lang === "ko" ? `${m}월 ${d}일` : `${MONTHS[m - 1]} ${d}`;
}

export const count = (value: number): string => value.toLocaleString("en-US");

export function toMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** The calendar date at a UTC offset (minutes east of UTC, -480 for Las Vegas in winter), whatever the visitor's own zone. */
export function eventToday(utcOffsetMinutes: number, now: Date = new Date()): string {
  const local = new Date(now.getTime() + utcOffsetMinutes * 60_000);
  return `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`;
}

function dayNumber(iso: string): number {
  const { y, m, d } = dateParts(iso);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

/** The ISO date `offset` days after `iso`. */
export function addDays(iso: string, offset: number): string {
  return new Date((dayNumber(iso) + offset) * DAY_MS).toISOString().slice(0, 10);
}

/** Every date from `start` to `end`, both included. */
export function dayList(start: string, end: string): string[] {
  const days: string[] = [];
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

export type Phase = { phase: "before"; days: number } | { phase: "during"; day: number } | { phase: "after" };

export function eventPhase(today: string, event: { start: string; end: string }): Phase {
  const now = dayNumber(today), start = dayNumber(event.start), end = dayNumber(event.end);
  if (now < start) return { phase: "before", days: start - now };
  if (now > end) return { phase: "after" };
  return { phase: "during", day: now - start + 1 };
}
