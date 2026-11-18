"use client";

import Link from "next/link";
import { type SetStateAction, useEffect, useId, useMemo, useRef } from "react";

import { DataState } from "@/components/data-state";
import { SessionRow } from "@/components/session-row";
import { useLoad } from "@/lib/data";
import { type Filters, type Sort, applyFilters, emptyFilters, parseFilters, sortSessions, toSearch } from "@/lib/filters";
import { count } from "@/lib/format";
import { makeLabels } from "@/lib/labels";
import { sectionHref } from "@/lib/nav";
import { hasPrefs, rank } from "@/lib/recommend";
import { MAX_QUERY } from "@/lib/search";
import {
  PAGE_SIZE, activeChips, chosenDay, clearFilters, currentSort, offeredOnly, prefsHref, sortChoices, sortName,
} from "@/lib/session-list";
import { EVENTS, type Lang, type Year, indexUrl } from "@/lib/site";
import { text } from "@/lib/text";
import type { IndexFile } from "@/lib/types";
import { usePaging } from "@/lib/use-paging";
import { useQueryState } from "@/lib/use-query-state";
import { usePins, usePrefs } from "@/lib/use-stored";

import { FilterPanel } from "./filter-panel";
import { SessionTable } from "./session-table";

const NO_SESSIONS: IndexFile["sessions"] = [];
const NO_FACETS: IndexFile["facets"] = { topic: [], service: [], role: [], industry: [], interest: [], type: [], venue: [], level: [], day: [] };
const EMPTY_FILTERS = emptyFilters();

/**
 * The sessions of one year: words, facets and flags narrow the index in the browser, and the filters live in
 * the query string (see useQueryState).
 */
export function SessionList({ lang, year }: { lang: Lang; year: Year }) {
  const t = text(lang);
  const { state, retry } = useLoad<IndexFile>(indexUrl(year, lang));
  const index = state.status === "ready" ? state.data : null;
  const sessions = index?.sessions ?? NO_SESSIONS;
  const { pins } = usePins(year);
  const [prefs] = usePrefs();
  const searchId = useId();
  const sortId = useId();

  const [asked, setFilters, read] = useQueryState<Filters>(parseFilters, toSearch, EMPTY_FILTERS);
  // Facet values the index does not offer (a hand-made address) are dropped, from the screen and then from the address.
  const filters = useMemo(() => (index ? offeredOnly(asked, index.facets) : asked), [index, asked]);
  useEffect(() => {
    if (filters !== asked) setFilters(filters);
  }, [filters, asked, setFilters]);

  const sort = currentSort(year, filters.sort);
  const day = chosenDay(filters);
  const ranked = useMemo(() => (sort === "match" ? rank(sessions, prefs) : []), [sort, sessions, prefs]);
  const scores = useMemo(() => new Map(ranked.map((entry) => [entry.session.key, entry.score])), [ranked]);
  const whys = useMemo(() => new Map(ranked.map((entry) => [entry.session.key, entry.why])), [ranked]);
  const results = useMemo(
    () => sortSessions(applyFilters(sessions, filters, pins), sort, { day, scores }),
    [sessions, filters, pins, sort, day, scores],
  );
  const label = useMemo(() => makeLabels(index?.facets ?? NO_FACETS), [index]);
  // Chips wait for the index, so they never show a raw value id while the names are loading.
  const chips = index ? activeChips(filters, label, t) : [];

  // Sixty rows at a time; any change of what is shown starts again at sixty. Coming back to an address
  // (back from a session) starts from the rows shown there.
  const scope = JSON.stringify([filters.q, filters.facets, filters.newOnly, filters.pinnedOnly, sort]);
  const address = read ? sectionHref(lang, year, "sessions") + toSearch(filters) : null;
  const paging = usePaging("ri.rows", address, scope, PAGE_SIZE);
  const { limit } = paging;
  const visible = results.slice(0, limit);
  const rest = results.length - visible.length;

  /** A change made by the visitor. */
  const change = (next: SetStateAction<Filters>) => {
    paging.changed();
    setFilters(next);
  };

  // Keyboard focus is moved when the control that had it goes away: a removed chip, or a used "show more".
  const searchRef = useRef<HTMLInputElement>(null);
  const chipsRef = useRef<HTMLUListElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const focusChip = useRef<number | null>(null);
  const focusRow = useRef<number | null>(null);
  useEffect(() => {
    const at = focusChip.current;
    if (at === null) return;
    focusChip.current = null;
    const left = chipsRef.current?.querySelectorAll<HTMLButtonElement>("button:not(.clear)") ?? [];
    (left.length ? left[Math.min(at, left.length - 1)] : searchRef.current)?.focus();
  }, [filters]);
  useEffect(() => {
    const at = focusRow.current;
    if (at === null) return;
    focusRow.current = null;
    resultsRef.current?.querySelectorAll<HTMLAnchorElement>(".srow h3 a, .stable tbody a")[at]?.focus();
  }, [limit]);

  const removeChip = (at: number, next: Filters) => {
    focusChip.current = at;
    change(next);
  };
  const clearAll = () => {
    focusChip.current = 0;
    change(clearFilters);
  };
  const showMore = () => {
    focusRow.current = limit;
    paging.more();
  };
  const choose = (next: Sort) => change((current) => ({ ...current, sort: next === sortChoices(year)[0] ? null : next }));
  const setView = (view: Filters["view"]) => change((current) => ({ ...current, view }));

  const scheduled = EVENTS[year].hasSchedule;
  return (
    <main id="main">
      <div className="wrap">
        <div className="phead">
          <div>
            <h1>{t.listTitle(year)}</h1>
            <p>
              <span role="status">{index ? t.listCount(count(results.length), count(sessions.length)) : ""}</span>
              {scheduled && (index ? ` · ${t.localTime}` : t.localTime)}
            </p>
          </div>
          <div className="phead-actions">
            <div className="seg-page" role="group" aria-label={t.viewLabel}>
              <button type="button" aria-pressed={filters.view === "cards"} onClick={() => setView("cards")}>{t.viewCards}</button>
              <button type="button" aria-pressed={filters.view === "table"} onClick={() => setView("table")}>{t.viewTable}</button>
            </div>
            <label className="sr" htmlFor={sortId}>{t.sortLabel}</label>
            <select id={sortId} className="select" value={sort} onChange={(event) => choose(event.target.value as Sort)}>
              {sortChoices(year).map((choice) => <option key={choice} value={choice}>{sortName(t, choice)}</option>)}
            </select>
          </div>
        </div>
        <label className="sr" htmlFor={searchId}>{t.searchLabel}</label>
        <input ref={searchRef} id={searchId} className="input" type="search" placeholder={t.searchPh} autoComplete="off" maxLength={MAX_QUERY}
          value={filters.q} onChange={(event) => { const q = event.target.value; change((current) => ({ ...current, q })); }} />
        {chips.length > 0 && (
          <ul ref={chipsRef} className="active">
            {chips.map((chip, at) => (
              <li key={chip.id}>
                <button type="button" aria-label={t.removeFilter(chip.name)} onClick={() => removeChip(at, chip.without)}>
                  {chip.name} <span aria-hidden="true">×</span>
                </button>
              </li>
            ))}
            <li><button type="button" className="clear" onClick={clearAll}>{t.clearAll}</button></li>
          </ul>
        )}
        <DataState state={state} retry={retry} lang={lang}>
          {(data) => (
            <div className="lgrid section">
              <FilterPanel index={data} filters={filters} pins={pins} t={t} onChange={change} />
              <section ref={resultsRef} className="panel results">
                <h2 className="sr">{t.resultsHeading}</h2>
                {sort === "match" && !hasPrefs(prefs) && (
                  <p className="meta">{t.sortMatchHint} <Link href={prefsHref(lang, year)}>{t.goPrefs}</Link></p>
                )}
                {results.length === 0 ? (
                  <div className="empty"><b>{t.emptyTitle}</b>{t.emptyBody}</div>
                ) : filters.view === "table" ? (
                  <SessionTable sessions={visible} lang={lang} year={year} label={label} t={t} day={day} />
                ) : (
                  visible.map((session) => (
                    <SessionRow key={session.key} session={session} lang={lang} year={year} label={label} t={t}
                      showOneLine pin day={day} why={whys.get(session.key)} />
                  ))
                )}
                <div className="results-foot">
                  <span>{t.dataDate(data.generatedAt.slice(0, 10))}</span>
                  {rest > 0 && <button type="button" className="btn" onClick={showMore}>{t.showMore(count(Math.min(rest, PAGE_SIZE)))}</button>}
                </div>
              </section>
            </div>
          )}
        </DataState>
      </div>
    </main>
  );
}
