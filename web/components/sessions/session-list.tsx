"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { DataState } from "@/components/data-state";
import { SessionRow } from "@/components/session-row";
import { useLoad } from "@/lib/data";
import { type Filters, type Sort, applyFilters, emptyFilters, parseFilters, sortSessions, toSearch } from "@/lib/filters";
import { count } from "@/lib/format";
import { makeLabels } from "@/lib/labels";
import { hasPrefs, rank } from "@/lib/recommend";
import {
  PAGE_SIZE, activeChips, chosenDay, clearFilters, currentSort, prefsHref, sortChoices, sortName,
} from "@/lib/session-list";
import { EVENTS, type Lang, type Year, indexUrl } from "@/lib/site";
import { text } from "@/lib/text";
import type { IndexFile } from "@/lib/types";
import { usePins, usePrefs } from "@/lib/use-stored";

import { FilterPanel } from "./filter-panel";
import { SessionTable } from "./session-table";

const NO_SESSIONS: IndexFile["sessions"] = [];
const NO_FACETS: IndexFile["facets"] = { topic: [], service: [], role: [], industry: [], interest: [], type: [], venue: [], level: [], day: [] };

/**
 * The sessions of one year: words, facets and flags narrow the index in the browser, and the filters live in
 * the query string. The address is read after mount and rewritten with replaceState on every change.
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

  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [read, setRead] = useState(false);
  // The query string this list last read or wrote. The header link to this same list, and back and forward,
  // keep the page mounted, so the filters are read again when such a step brings another query string.
  // Replace steps are left alone: they are this list's own writes, and Next.js repeats each one a little later.
  const known = useRef<string | null>(null);
  useEffect(() => {
    const path = window.location.pathname;
    const sync = () => {
      // Another page's step (the router may still be on its way out) is not this list's business.
      if (window.location.pathname !== path) return;
      if (window.location.search === known.current) return;
      known.current = window.location.search;
      setFilters(parseFilters(window.location.search));
    };
    // The event fires inside the router's own commit, so the state change waits for it to finish.
    const onEntry = (event: Event) => {
      if ((event as Event & { navigationType?: string | null }).navigationType !== "replace") queueMicrotask(sync);
    };
    sync();
    setRead(true);
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    navigation?.addEventListener("currententrychange", onEntry);
    window.addEventListener("popstate", sync);
    return () => {
      navigation?.removeEventListener("currententrychange", onEntry);
      window.removeEventListener("popstate", sync);
    };
  }, []);
  useEffect(() => {
    if (!read) return;
    const search = toSearch(filters);
    known.current = search;
    if (search === window.location.search) return;
    try {
      window.history.replaceState(null, "", window.location.pathname + search);
    } catch {
      // Safari refuses more than a hundred calls in thirty seconds; the next change writes the address again.
    }
  }, [filters, read]);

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

  // Sixty rows at a time; any change of what is shown starts again at sixty.
  const scope = JSON.stringify([filters.q, filters.facets, filters.newOnly, filters.pinnedOnly, sort]);
  const [paging, setPaging] = useState({ scope, limit: PAGE_SIZE });
  // A new scope starts again at one page, also when it returns to a scope seen before.
  if (paging.scope !== scope) setPaging({ scope, limit: PAGE_SIZE });
  const limit = paging.scope === scope ? paging.limit : PAGE_SIZE;
  const visible = results.slice(0, limit);
  const rest = results.length - visible.length;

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
    setFilters(next);
  };
  const clearAll = () => {
    focusChip.current = 0;
    setFilters(clearFilters);
  };
  const showMore = () => {
    focusRow.current = limit;
    setPaging({ scope, limit: limit + PAGE_SIZE });
  };
  const choose = (next: Sort) => setFilters((current) => ({ ...current, sort: next === sortChoices(year)[0] ? null : next }));
  const setView = (view: Filters["view"]) => setFilters((current) => ({ ...current, view }));

  const scheduled = EVENTS[year].hasSchedule;
  return (
    <main>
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
        <input ref={searchRef} id={searchId} className="input" type="search" placeholder={t.searchPh} autoComplete="off" maxLength={100}
          value={filters.q} onChange={(event) => { const q = event.target.value; setFilters((current) => ({ ...current, q })); }} />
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
              <FilterPanel index={data} filters={filters} pins={pins} t={t} onChange={setFilters} />
              <section ref={resultsRef} className="panel results">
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
                  {rest > 0 && <button type="button" className="btn" onClick={showMore}>{t.showMore(Math.min(rest, PAGE_SIZE))}</button>}
                </div>
              </section>
            </div>
          )}
        </DataState>
      </div>
    </main>
  );
}
