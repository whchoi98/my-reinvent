"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { DataState } from "@/components/data-state";
import { useLoad } from "@/lib/data";
import { longDate, shortDate } from "@/lib/format";
import { sessionHref } from "@/lib/nav";
import { type GroupBy, type NewsGroup, type NewsQuery, filterNews, groupNews, parseNewsQuery, toNewsSearch } from "@/lib/news";
import { type Lang, type Year, indexUrl, whatsNewUrl } from "@/lib/site";
import { type Text, text } from "@/lib/text";
import type { IndexFile, NewsItem, WhatsNewFile } from "@/lib/types";

/** Announcements drawn at once, across groups, and added by each "show more". */
export const PAGE = 80;
const DEFAULTS: NewsQuery = { q: "", category: "", group: "date" };

/**
 * The What's New screen of one year. The words, the category and the grouping live in the address;
 * they are read after mount, so the server HTML and the first client render agree.
 */
export function WhatsNewView({ lang, year }: { lang: Lang; year: Year }) {
  const { state, retry } = useLoad<WhatsNewFile>(whatsNewUrl(year));
  const [query, setQuery] = useState<NewsQuery>(DEFAULTS);
  const [read, setRead] = useState(false);
  useEffect(() => {
    setQuery(parseNewsQuery(window.location.search));
    setRead(true);
  }, []);
  useEffect(() => {
    if (!read) return;
    const search = toNewsSearch(query);
    if (search !== window.location.search) window.history.replaceState(null, "", window.location.pathname + search + window.location.hash);
  }, [query, read]);
  return (
    <main>
      <div className="wrap">
        {state.status !== "ready" && <div className="phead"><div><h1>What&apos;s New</h1></div></div>}
        <DataState state={state} retry={retry} lang={lang}>
          {(file) => <NewsBody file={file} query={query} onChange={setQuery} lang={lang} year={year} />}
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

export function NewsBody({ file, query, onChange, lang, year }: { file: WhatsNewFile; query: NewsQuery; onChange: Change; lang: Lang; year: Year }) {
  const t = text(lang);
  // A category the file does not have (an old address) shows everything.
  const category = file.categories.some((item) => item.id === query.category) ? query.category : "";
  const found = useMemo(() => filterNews(file.items, { q: query.q, category, lang }), [file.items, query.q, category, lang]);
  // With one category chosen, grouping by category shows that group alone, not the other categories of its items.
  const groups = useMemo(
    () => groupNews(found, query.group, category ? file.categories.filter((item) => item.id === category) : file.categories),
    [found, query.group, category, file.categories],
  );
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  // The extra pages belong to one set of conditions; new conditions start again at one page.
  const key = `${query.q}\n${category}\n${query.group}`;
  const [more, setMore] = useState({ key, limit: PAGE });
  const limit = more.key === key ? more.limit : PAGE;
  const shown = take(groups, limit);
  const names = useMemo(() => new Map(file.categories.map((item) => [item.id, item.label[lang]])), [file.categories, lang]);
  // The session list is fetched only when some announcement links to a session.
  const linked = file.items.some((item) => item.sessions.length > 0);
  const index = useLoad<IndexFile>(linked ? indexUrl(year, lang) : null);
  const titles = useMemo(
    () => (index.state.status === "ready" ? new Map(index.state.data.sessions.map((session) => [session.key, session.title])) : null),
    [index.state],
  );
  const setGroup = (group: GroupBy) => onChange((current) => ({ ...current, group }));
  const setCategory = (id: string) => onChange((current) => ({ ...current, category: id }));
  return (
    <>
      <div className="phead">
        <div>
          <h1>What&apos;s New</h1>
          <p aria-live="polite">{t.newsLead(longDate(file.range.from, lang), file.items.length)} · {t.newsShown(found.length)}</p>
        </div>
        <div className="phead-actions">
          <div className="seg-page" role="group" aria-label={t.groupLabel}>
            <button type="button" aria-pressed={query.group === "date"} onClick={() => setGroup("date")}>{t.groupDate}</button>
            <button type="button" aria-pressed={query.group === "category"} onClick={() => setGroup("category")}>{t.groupCategory}</button>
          </div>
        </div>
      </div>
      <input className="input" type="search" aria-label={t.newsSearch} placeholder={t.newsSearchPh} maxLength={100}
        value={query.q} onChange={(event) => { const q = event.target.value; onChange((current) => ({ ...current, q })); }} />
      <div className="chips wchips" role="group" aria-label={t.categoryLabel}>
        <button type="button" className="chip" aria-pressed={category === ""} onClick={() => setCategory("")}>{t.allCategories}</button>
        {file.categories.map((item) => (
          <button key={item.id} type="button" className="chip" aria-pressed={category === item.id}
            onClick={() => setCategory(category === item.id ? "" : item.id)}>
            {item.label[lang]} <span className="mono">{item.count}</span>
          </button>
        ))}
      </div>
      {total === 0 && <div className="empty"><b>{t.newsEmptyTitle}</b>{t.newsEmptyBody}</div>}
      {shown.map((group) => (
        <section key={group.id} className="wgroup">
          <h2>
            {query.group === "date" ? <time className="mono" dateTime={group.id}>{shortDate(group.id, lang)}</time> : names.get(group.id)}
            <small>{t.newsGroupCount(group.size)}</small>
          </h2>
          <ul className="panel wlist">
            {group.items.map((item) => (
              <NewsEntry key={item.id} item={item} by={query.group} names={names} titles={titles} lang={lang} year={year} t={t} />
            ))}
          </ul>
        </section>
      ))}
      {total > limit && (
        <div className="results-foot">
          <button type="button" className="btn" onClick={() => setMore({ key, limit: limit + PAGE })}>
            {t.showMore(Math.min(PAGE, total - limit))}
          </button>
        </div>
      )}
    </>
  );
}

type EntryProps = {
  item: NewsItem; by: GroupBy; names: Map<string, string>; titles: Map<string, string> | null; lang: Lang; year: Year; t: Text;
};

/** One announcement. Linked sessions show once the session list is in, and only those still on it. */
export function NewsEntry({ item, by, names, titles, lang, year, t }: EntryProps) {
  const sessions = titles ? item.sessions.filter((session) => titles.has(session.key)) : [];
  return (
    <li className="witem">
      <h3><a href={item.url} target="_blank" rel="noopener noreferrer" title={t.openOriginal}>{item.title[lang]}</a></h3>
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
