"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { DataState } from "@/components/data-state";
import { useLoad, useLoadAll } from "@/lib/data";
import { addDays, count, longDate, monthLabel, shortDate } from "@/lib/format";
import { newsHref, sectionHref, sessionHref } from "@/lib/nav";
import {
  type GroupBy, type NewsGroup, type NewsQuery, activePeriod, filterNews, groupNews, isFresh, parseNewsQuery, resolveSpan, toNewsSearch,
} from "@/lib/news";
import { MAX_QUERY } from "@/lib/search";
import { type Lang, type Year, indexUrl, newsIndexUrl, newsMonthUrl } from "@/lib/site";
import { type Text, text } from "@/lib/text";
import type { IndexFile, NewsIndexFile, NewsItem, NewsMonthFile } from "@/lib/types";
import { usePaging } from "@/lib/use-paging";
import { useQueryState } from "@/lib/use-query-state";

/** Announcements drawn at once, across groups, and added by each "show more". */
export const PAGE = 80;
const DEFAULTS: NewsQuery = { q: "", category: "", group: "date", period: "", from: "", to: "" };

/**
 * The What's New screen of one year. The words, the category, the grouping and the period live in the address
 * (see useQueryState). The index comes first; the month files of the chosen period come after it.
 */
export function WhatsNewView({ lang, year }: { lang: Lang; year: Year }) {
  const t = text(lang);
  const { state, retry } = useLoad<NewsIndexFile>(newsIndexUrl(year));
  const [query, setQuery, read] = useQueryState<NewsQuery>(parseNewsQuery, toNewsSearch, DEFAULTS);
  return (
    <main id="main">
      <div className="wrap">
        {state.status !== "ready" && <div className="phead"><div><h1>{t.newsTitle}</h1></div></div>}
        <DataState state={state} retry={retry} lang={lang}>
          {(index) => <NewsBody index={index} query={query} onChange={setQuery} lang={lang} year={year} read={read} />}
        </DataState>
      </div>
    </main>
  );
}

type Change = (update: (query: NewsQuery) => NewsQuery) => void;

/**
 * The groups to draw: the first `limit` rows in display order, each group with its full size for the heading.
 * A row repeated under two categories counts twice.
 */
function take(groups: NewsGroup[], limit: number): (NewsGroup & { size: number })[] {
  const shown: (NewsGroup & { size: number })[] = [];
  let left = limit;
  for (const group of groups) {
    if (left <= 0) break;
    shown.push({ id: group.id, items: group.items.slice(0, left), size: group.items.length });
    left -= group.items.length;
  }
  return shown;
}

/** The visitor's UTC date, "YYYY-MM-DD". */
const utcToday = (): string => new Date().toISOString().slice(0, 10);

type BodyProps = {
  index: NewsIndexFile; query: NewsQuery; onChange: Change; lang: Lang; year: Year; read?: boolean;
  /** The date taken as today (tests pin it). Without it the visitor's UTC date is read after mount. */
  today?: string;
};

/** `read` tells that `query` came from the address, so the rows shown there before can come back. */
export function NewsBody({ index, query, onChange, lang, year, read = false, today }: BodyProps) {
  const t = text(lang);
  // The date is browser-only: the server render and the first client render know none, the effect sets it.
  const [now, setNow] = useState<string | null>(today ?? null);
  useEffect(() => { setNow(today ?? utcToday()); }, [today]);
  const monthIds = useMemo(() => index.months.map((month) => month.id), [index.months]);
  const span = useMemo(
    () => (now ? resolveSpan(query, monthIds, now) : { months: [], from: "", to: "" }),
    [query, monthIds, now],
  );
  const active = activePeriod(query, monthIds);
  // "Search all dates" disappears when pressed; the focus then goes to the period chip it pressed.
  const periodGroup = useRef<HTMLDivElement>(null);
  const focusPeriod = useRef(false);
  useEffect(() => {
    if (!focusPeriod.current || active !== "all") return;
    focusPeriod.current = false;
    periodGroup.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
  }, [active]);
  const urls = useMemo(() => span.months.map((month) => newsMonthUrl(year, month)), [span.months, year]);
  const loaded = useLoadAll<NewsMonthFile>(urls);
  // A month the index lists is there or about to be (the lists go up after their files), so a missing one
  // gets the retry of a failure, not the "not there" notice.
  const state = !now ? ({ status: "loading" } as const) : loaded.state.status === "missing" ? ({ status: "failed" } as const) : loaded.state;
  const items = useMemo(() => (state.status === "ready" ? state.data.flatMap((month) => month.items) : []), [state]);
  const inSpan = useMemo(() => filterNews(items, { q: "", category: "", lang, from: span.from, to: span.to }), [items, lang, span.from, span.to]);
  // A category the index does not have (an old address) shows everything.
  const category = index.categories.some((item) => item.id === query.category) ? query.category : "";
  const found = useMemo(() => filterNews(inSpan, { q: query.q, category, lang }), [inSpan, query.q, category, lang]);
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const item of inSpan) for (const id of item.categories) result.set(id, (result.get(id) ?? 0) + 1);
    return result;
  }, [inSpan]);
  // With one category chosen, grouping by category shows that group alone, not the other categories of its items.
  const groups = useMemo(
    () => groupNews(found, query.group, category ? index.categories.filter((item) => item.id === category) : index.categories),
    [found, query.group, category, index.categories],
  );
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  // The extra pages belong to one set of conditions; new conditions start again at one page.
  const key = [query.q, category, query.group, query.period, query.from, query.to].join("\n");
  const paging = usePaging("ri.news", read ? sectionHref(lang, year, "whats-new") + toNewsSearch(query) : null, key, PAGE);
  const { limit } = paging;
  const shown = take(groups, limit);
  const names = useMemo(() => new Map(index.categories.map((item) => [item.id, item.label[lang]])), [index.categories, lang]);
  // The session list is fetched only when some announcement links to a session.
  const linked = items.some((item) => item.sessions.length > 0);
  const sessionList = useLoad<IndexFile>(linked ? indexUrl(year, lang) : null);
  const titles = useMemo(
    () => (sessionList.state.status === "ready" ? new Map(sessionList.state.data.sessions.map((session) => [session.key, session.title])) : null),
    [sessionList.state],
  );
  /** A change made by the visitor. */
  const change: Change = (update) => {
    paging.changed();
    onChange(update);
  };
  const setGroup = (group: GroupBy) => change((current) => ({ ...current, group }));
  const setCategory = (id: string) => change((current) => ({ ...current, category: id }));
  const setPeriod = (period: string) => change((current) => ({ ...current, period, from: "", to: "" }));
  // A start after the end (or an end before the start) clears the other date, so the range never reverses.
  const setFrom = (from: string) => change((current) => ({ ...current, period: "", from, to: from && current.to && from > current.to ? "" : current.to }));
  const setTo = (to: string) => change((current) => ({ ...current, period: "", to, from: to && current.from && to < current.from ? "" : current.from }));
  // The 7-day chip only makes sense while the newest month is this month or the one before it.
  const newest = monthIds[0];
  const recent = now !== null && newest !== undefined && (newest === now.slice(0, 7) || newest === addDays(`${now.slice(0, 7)}-01`, -1).slice(0, 7));
  const chip = (id: string, label: React.ReactNode, onClick: () => void) => (
    <button key={id} type="button" className="chip" aria-pressed={active === id} onClick={onClick}>{label}</button>
  );
  return (
    <>
      <div className="phead">
        <div>
          <h1>{t.newsTitle}</h1>
          <p aria-live="polite">
            {t.newsLead(longDate(index.range.from, lang), count(index.total))}
            {state.status === "ready" && <> · {t.newsShown(count(found.length))}</>}
          </p>
        </div>
        <div className="phead-actions">
          <div className="seg-page" role="group" aria-label={t.groupLabel}>
            <button type="button" aria-pressed={query.group === "date"} onClick={() => setGroup("date")}>{t.groupDate}</button>
            <button type="button" aria-pressed={query.group === "category"} onClick={() => setGroup("category")}>{t.groupCategory}</button>
          </div>
        </div>
      </div>
      <div className="period">
        <div ref={periodGroup} className="chips pchips" role="group" aria-label={t.periodLabel}>
          {chip("default", t.periodDefault, () => setPeriod(""))}
          {recent && chip("7d", t.period7d, () => setPeriod("7d"))}
          {index.months.map((month) => chip(month.id, <>{monthLabel(month.id, lang)} <span className="mono">{count(month.count)}</span></>, () => setPeriod(month.id)))}
          {chip("all", t.periodAll, () => setPeriod("all"))}
        </div>
        <div className="dates">
          <label>
            <span>{t.periodFrom}</span>
            <input type="date" min={index.range.from} max={index.range.to} value={query.from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label>
            <span>{t.periodTo}</span>
            <input type="date" min={index.range.from} max={index.range.to} value={query.to} onChange={(event) => setTo(event.target.value)} />
          </label>
        </div>
      </div>
      <input className="input" type="search" aria-label={t.newsSearch} placeholder={t.newsSearchPh} maxLength={MAX_QUERY}
        value={query.q} onChange={(event) => { const q = event.target.value; change((current) => ({ ...current, q })); }} />
      <DataState state={state} retry={loaded.retry} lang={lang}>
        {() => (
          <>
            <div className="chips wchips" role="group" aria-label={t.categoryLabel}>
              <button type="button" className="chip" aria-pressed={category === ""} onClick={() => setCategory("")}>{t.allCategories}</button>
              {/* A category with nothing in the chosen period is left out, unless it is the one chosen. */}
              {index.categories.filter((item) => (counts.get(item.id) ?? 0) > 0 || item.id === category).map((item) => (
                <button key={item.id} type="button" className="chip" aria-pressed={category === item.id}
                  onClick={() => setCategory(category === item.id ? "" : item.id)}>
                  {item.label[lang]} <span className="mono">{count(counts.get(item.id) ?? 0)}</span>
                </button>
              ))}
            </div>
            {total === 0 && (
              <div className="empty">
                <b>{t.newsEmptyTitle}</b>{t.newsEmptyBody}
                {active !== "all" && (
                  <p>
                    <button type="button" className="btn" onClick={() => { focusPeriod.current = true; setPeriod("all"); }}>{t.periodWiden}</button>
                  </p>
                )}
              </div>
            )}
            {shown.map((group) => (
              <section key={group.id} className="wgroup">
                <h2>
                  {query.group === "date" ? <time className="mono" dateTime={group.id}>{shortDate(group.id, lang)}</time> : names.get(group.id)}
                  <small>{t.newsGroupCount(count(group.size))}</small>
                </h2>
                <ul className="panel wlist">
                  {group.items.map((item) => (
                    <NewsEntry key={item.id} item={item} by={query.group} names={names} titles={titles} lang={lang} year={year} today={now} t={t} />
                  ))}
                </ul>
              </section>
            ))}
            {total > limit && (
              <div className="results-foot">
                <button type="button" className="btn" onClick={paging.more}>
                  {t.showMore(count(Math.min(PAGE, total - limit)))}
                </button>
              </div>
            )}
          </>
        )}
      </DataState>
    </>
  );
}

type EntryProps = {
  item: NewsItem; by: GroupBy; names: Map<string, string>; titles: Map<string, string> | null; lang: Lang; year: Year;
  /** The visitor's UTC date, null before it is known. */
  today: string | null; t: Text;
};

/** One announcement. Linked sessions show once the session list is in, and only those still on it. */
export function NewsEntry({ item, by, names, titles, lang, year, today, t }: EntryProps) {
  const sessions = titles ? item.sessions.filter((session) => titles.has(session.key)) : [];
  return (
    <li className="witem">
      <h3>
        {today !== null && isFresh(item.date, today) && <span className="fresh">{t.fresh}</span>}
        <Link prefetch={false} href={newsHref(lang, year, item.id)}>{item.title[lang]}</Link>
      </h3>
      {lang === "ko" && item.title.ko !== item.title.en && <p className="orig" lang="en">{item.title.en}</p>}
      <p className="sum">{item.summary[lang]}</p>
      <ul className="tags">
        {item.categories.map((id) => <li key={id}>{names.get(id) ?? id}</li>)}
        {by === "category" && <li><time className="mono" dateTime={item.date}>{shortDate(item.date, lang)}</time></li>}
      </ul>
      {sessions.length > 0 && (
        <p className="meta">
          {t.linkedSessions}:{" "}
          {sessions.map((session, position) => (
            <span key={session.key}>
              {position > 0 && ", "}
              <Link prefetch={false} href={sessionHref(lang, year, session.key)}>{titles?.get(session.key)}</Link>
            </span>
          ))}
        </p>
      )}
    </li>
  );
}
