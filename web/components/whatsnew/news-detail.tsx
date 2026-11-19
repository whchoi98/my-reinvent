"use client";

import Link from "next/link";

import { DataState } from "@/components/data-state";
import { useLoad } from "@/lib/data";
import { longDate, shortDate } from "@/lib/format";
import { newsHref, sectionHref } from "@/lib/nav";
import { AWS_HOSTS, outsideHref } from "@/lib/safe-url";
import { type Lang, NEWS_ID, type Year, newsIndexUrl, newsItemUrl } from "@/lib/site";
import { text } from "@/lib/text";
import type { Insight, NewsDetailFile, NewsIndexFile, NewsItem } from "@/lib/types";

/** How many other announcements the side column lists. */
const LATEST_SHOWN = 6;

/** One announcement: the stored write-up in the visitor's language, the link to the AWS original last. */
export function NewsDetail({ lang, year, id }: { lang: Lang; year: Year; id: string }) {
  const t = text(lang);
  const detail = useLoad<NewsDetailFile>(newsItemUrl(year, id));
  // The category names and the latest announcements come from the index; until it arrives the chips show the ids.
  const list = useLoad<NewsIndexFile>(detail.state.status === "ready" ? newsIndexUrl(year) : null);
  const categories = list.state.status === "ready" ? list.state.data.categories : null;
  const latest = list.state.status === "ready" ? list.state.data.latest : null;
  return (
    <main id="main">
      <div className="wrap">
        {detail.state.status !== "ready" && (
          <p className="crumb"><Link href={sectionHref(lang, year, "whats-new")}>{t.newsBack}</Link></p>
        )}
        <DataState state={detail.state} retry={detail.retry} lang={lang}>
          {(item) => <NewsDetailBody item={item} lang={lang} year={year} categories={categories} latest={latest} />}
        </DataState>
      </div>
    </main>
  );
}

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === "string");

/** True when a stored write-up has the shape the page draws; lengths and contents are the generator's concern. */
export function validInsight(value: unknown): value is Insight {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    ["headline", "benefit", "regions", "pricing", "oneLine"].every((key) => typeof v[key] === "string") &&
    isStrings(v.lead) && isStrings(v.takeaway) &&
    Array.isArray(v.features) &&
    v.features.every((group) => typeof group === "object" && group !== null && typeof (group as Insight["features"][number]).title === "string" && isStrings((group as Insight["features"][number]).points))
  );
}

type BodyProps = { item: NewsDetailFile; lang: Lang; year: Year; categories: NewsIndexFile["categories"] | null; latest: NewsItem[] | null };

/** The page itself, for a loaded file: the session page's layout, a header over a main column and a side column. */
export function NewsDetailBody({ item, lang, year, categories, latest }: BodyProps) {
  const t = text(lang);
  const list = sectionHref(lang, year, "whats-new");
  const stored = item.insight?.[lang];
  const write = validInsight(stored) ? stored : null;
  const headline = write?.headline ?? item.title?.[lang] ?? "";
  const original = outsideHref(item.url, AWS_HOSTS);
  const name = (id: string) => categories?.find((category) => category.id === id)?.label[lang] ?? id;
  const others = (Array.isArray(latest) ? latest : [])
    .filter((entry) => entry.id !== item.id && NEWS_ID.test(entry.id))
    .slice(0, LATEST_SHOWN);
  return (
    <article className="ndetail">
      {/* React puts this title ahead of the one from the metadata. */}
      <title>{`${headline} | ${t.title}`}</title>
      <p className="crumb"><Link href={list}>{t.newsBack}</Link></p>
      <div className="dhead">
        <div>
          <div className="nmeta">
            {item.categories?.length > 0 && (
              <ul className="tags">
                {item.categories.map((id) => <li key={id}><Link href={`${list}?category=${encodeURIComponent(id)}`}>{name(id)}</Link></li>)}
              </ul>
            )}
            <span>{t.newsDate} <time dateTime={item.date}>{longDate(item.date, lang)}</time></span>
          </div>
          <h1>{headline}</h1>
          {write && <p className="lead">{write.benefit}</p>}
          {lang === "ko" && write && <p className="norig" lang="en">{item.title?.en}</p>}
        </div>
      </div>
      <div className="ngrid">
        <div className="nmain">
          {write ? (
            <>
              {write.lead.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
              {write.features.length > 0 && (
                <section>
                  <h2>{t.newsFeatures}</h2>
                  <div className="ngroups">
                    {write.features.map((group, i) => (
                      <div key={i}>
                        <h3>{group.title}</h3>
                        <ul>{group.points.map((point, j) => <li key={j}>{point}</li>)}</ul>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              <dl className="nfacts">
                <dt>{t.newsRegions}</dt><dd>{write.regions}</dd>
                <dt>{t.newsPricing}</dt><dd>{write.pricing}</dd>
              </dl>
              <section>
                <h2>{t.newsOneLine}</h2>
                <p className="noneline">{write.oneLine}</p>
              </section>
              <section>
                <h2>{t.newsTakeaway}</h2>
                {write.takeaway.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
              </section>
            </>
          ) : (
            <>
              <p>{item.summary?.[lang]}</p>
              <p className="meta">{t.newsNoInsight}</p>
            </>
          )}
          <div className="nlink">
            {original && <a className="btn" href={original} target="_blank" rel="noopener noreferrer">{t.newsOriginal}</a>}
            <p className="naddr">{item.url}</p>
          </div>
          <p className="ai-note">{t.newsNote}</p>
        </div>
        <aside className="nrail" aria-label={t.newsFacts}>
          <section className="panel">
            <h2>{t.newsFacts}</h2>
            <dl className="facts">
              <dt>{t.newsDate}</dt><dd>{longDate(item.date, lang)}</dd>
              {item.categories?.length > 0 && <><dt>{t.categoryLabel}</dt><dd>{item.categories.map(name).join(", ")}</dd></>}
            </dl>
          </section>
          {others.length > 0 && (
            <section className="panel">
              <h2>{t.newsLatest}</h2>
              <ul className="links">
                {others.map((entry) => (
                  <li key={entry.id}>
                    <Link prefetch={false} href={newsHref(lang, year, entry.id)}>{entry.title?.[lang]}</Link>
                    <small><time className="mono" dateTime={entry.date}>{shortDate(entry.date, lang)}</time></small>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </article>
  );
}
