"use client";

import Link from "next/link";

import { useLoadSome } from "@/lib/data";
import type { FacetName } from "@/lib/filters";
import { clock, longDate, shortDate } from "@/lib/format";
import type { Labels } from "@/lib/labels";
import { listHref } from "@/lib/links";
import { newsHref, sessionHref } from "@/lib/nav";
import { type Lang, NEWS_ID, type Year, newsItemUrl } from "@/lib/site";
import type { Text } from "@/lib/text";
import type { IndexFile, NewsDetailFile, SessionDetail } from "@/lib/types";

type Props = {
  session: SessionDetail; index: IndexFile | null; lang: Lang; year: Year; label: Labels; named: boolean; t: Text;
  onSeek: (sec: number) => void;
};

/** Tag groups in the order they are shown, with the list filter each one opens. */
const TAG_GROUPS: [keyof SessionDetail["tags"], FacetName][] = [
  ["topics", "topic"], ["services", "service"], ["interests", "interest"], ["roles", "role"], ["industries", "industry"],
];

/**
 * The side panels. A panel without content is left out. The first panel moves right under the video on
 * narrow screens (see the 980px rules in globals.css), so the chapters come first when there are any.
 * Rows and chips that show tag names wait for the names (`named`), so no identifier shows meanwhile.
 */
export function Rail({ session, index, lang, year, label, named, t, onSeek }: Props) {
  const tags = TAG_GROUPS.flatMap(([group, facet]) => session.tags[group].map((id) => ({ facet, id })));
  return (
    <aside className="rail" aria-label={t.facts}>
      {session.video && session.chapters.length > 0 && (
        <section className="panel">
          <h2>{t.chapters}</h2>
          <ol className="chapters">
            {session.chapters.map((chapter) => (
              <li key={chapter.startSec}>
                <button type="button" onClick={() => onSeek(chapter.startSec)}>
                  <time>{clock(chapter.startSec)}</time>
                  <span>{chapter.title[lang]}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      <Facts session={session} lang={lang} label={label} named={named} t={t} />
      {session.speakers.length > 0 && (
        <section className="panel">
          <h2>{t.speakers}</h2>
          <ul className="people">
            {session.speakers.map((speaker, i) => {
              const role = [speaker.title, speaker.company].filter(Boolean).join(", ");
              return <li key={i}>{speaker.name}{role && <small>{role}</small>}</li>;
            })}
          </ul>
        </section>
      )}
      {named && tags.length > 0 && (
        <section className="panel">
          <h2>{t.tagsTitle}</h2>
          <ul className="tags">
            {tags.map(({ facet, id }) => (
              <li key={`${facet}:${id}`}>
                <Link href={listHref(lang, year, { facets: { [facet]: [id] } })}>{label(facet, id)}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {session.whatsNew.length > 0 && <RelatedNews session={session} lang={lang} year={year} t={t} />}
      {session.related.length > 0 && index && <RelatedSessions session={session} index={index} lang={lang} year={year} label={label} t={t} />}
    </aside>
  );
}

function Facts({ session, lang, label, named, t }: Pick<Props, "session" | "lang" | "label" | "named" | "t">) {
  const { video } = session;
  const type = named ? session.type : null;
  const level = named ? session.level : null;
  if (!type && level === null && !video) return null;
  return (
    <section className="panel">
      <h2>{t.facts}</h2>
      <dl className="facts">
        {type && <><dt>{t.fType}</dt><dd>{label("type", type)}</dd></>}
        {level !== null && <><dt>{t.fLevel}</dt><dd>{label("level", level)}</dd></>}
        {video && (
          <>
            <dt>{t.fLength}</dt><dd className="mono">{clock(video.durationSec)}</dd>
            <dt>{t.fPublished}</dt><dd>{longDate(video.publishedAt, lang)}</dd>
          </>
        )}
      </dl>
    </section>
  );
}

type NewsLink = SessionDetail["whatsNew"][number];

/** The announcements to draw: each link with its loaded file, in the order of the links, without the files that are missing. */
export function relatedRows(links: NewsLink[], results: (NewsDetailFile | null)[]): { link: NewsLink; item: NewsDetailFile }[] {
  return links.flatMap((link, position) => {
    const item = results[position];
    return item ? [{ link, item }] : [];
  });
}

/** The section of related announcements, or nothing when none of the files came. The address comes from the checked link id. */
export function RelatedNewsList({ links, results, lang, year, t }: { links: NewsLink[]; results: (NewsDetailFile | null)[] } & Pick<Props, "lang" | "year" | "t">) {
  const rows = relatedRows(links, results);
  if (rows.length === 0) return null;
  return (
    <section className="panel">
      <h2>{t.relNews}</h2>
      <ul className="links">
        {rows.map(({ link, item }) => (
          <li key={link.id}>
            <Link prefetch={false} href={newsHref(lang, year, link.id)}>{item.title[lang]}</Link>
            <small><time className="mono" dateTime={item.date}>{shortDate(item.date, lang)}</time> · {link.relation === "covered" ? t.covered : t.related}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RelatedNews({ session, lang, year, t }: Pick<Props, "session" | "lang" | "year" | "t">) {
  const links = session.whatsNew.filter((link) => NEWS_ID.test(link.id));
  // An empty list fetches nothing. One file per announcement; a missing one only drops its own row.
  const { state } = useLoadSome<NewsDetailFile>(links.map((link) => newsItemUrl(year, link.id)));
  if (state.status !== "ready") return null;
  return <RelatedNewsList links={links} results={state.data} lang={lang} year={year} t={t} />;
}

function RelatedSessions({ session, index, lang, year, label, t }: Omit<Props, "onSeek" | "named"> & { index: IndexFile }) {
  const byKey = new Map(index.sessions.map((item) => [item.key, item]));
  const found = session.related.flatMap((key) => byKey.get(key) ?? []);
  if (found.length === 0) return null;
  return (
    <section className="panel">
      <h2>{t.relSessions}</h2>
      <ul className="links">
        {found.map((item) => {
          const facts = [
            item.code ?? (item.type ? label("type", item.type) : ""),
            item.level === null ? "" : String(item.level),
            item.video ? clock(item.video.durationSec) : "",
          ].filter(Boolean);
          return (
            <li key={item.key}>
              <Link prefetch={false} href={sessionHref(lang, year, item.key)}>{item.title}</Link>
              {facts.length > 0 && <small className="mono">{facts.join(" · ")}</small>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
