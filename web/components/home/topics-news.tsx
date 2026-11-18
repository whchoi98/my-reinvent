"use client";

import Link from "next/link";

import { type Loaded, byCount } from "@/lib/data";
import { compareText } from "@/lib/filters";
import { count, monthDay } from "@/lib/format";
import { listHref } from "@/lib/links";
import { sectionHref } from "@/lib/nav";
import { AWS_HOSTS, outsideHref } from "@/lib/safe-url";
import type { Lang, Year } from "@/lib/site";
import { type Text, text } from "@/lib/text";
import type { IndexFile, WhatsNewFile } from "@/lib/types";

/** The busiest topics beside the latest What's New items. The news column is left out only when its file failed or is missing. */
export function TopicsNews({ index, news, lang, year }: { index: IndexFile; news: Loaded<WhatsNewFile>; lang: Lang; year: Year }) {
  const t = text(lang);
  const topics = byCount(index.sessions, index.facets.topic, "topic").slice(0, 8);
  const max = topics[0]?.count || 1;
  return (
    <div className="section cols">
      <section aria-labelledby="tp-h">
        <div className="section-head">
          <h2 id="tp-h">{t.topicsTitle}</h2>
          <Link className="more" href={listHref(lang, year)}>{t.topicsAll(count(index.facets.topic.length))}</Link>
        </div>
        <ol className="panel rank">
          {topics.map((topic) => (
            <li key={topic.id}>
              <Link href={listHref(lang, year, { facets: { topic: [topic.id] } })}>
                <span className="rank-name">{topic.label}</span>
                <span className="rank-count">{count(topic.count)}</span>
                <span className="meter"><i style={{ width: `${Math.max(2, Math.round((topic.count / max) * 100))}%` }} /></span>
              </Link>
            </li>
          ))}
        </ol>
      </section>
      {news.status === "loading" && (
        <section aria-labelledby="nw-h">
          <div className="section-head"><h2 id="nw-h">{t.newsTitle}</h2></div>
          <div className="panel state" role="status">{t.loading}</div>
        </section>
      )}
      {news.status === "ready" && <News news={news.data} lang={lang} year={year} t={t} />}
    </div>
  );
}

function News({ news, lang, year, t }: { news: WhatsNewFile; lang: Lang; year: Year; t: Text }) {
  const latest = [...news.items].sort((a, b) => compareText(b.date, a.date)).slice(0, 6);
  const category = (id: string | undefined) => news.categories.find((item) => item.id === id)?.label[lang] ?? "";
  return (
    <section aria-labelledby="nw-h">
      <div className="section-head">
        <h2 id="nw-h">{t.newsTitle}</h2>
        <p>{t.newsSub(count(news.items.length))}</p>
      </div>
      <ul className="panel news">
        {latest.map((item) => {
          const name = category(item.categories[0]);
          const href = outsideHref(item.url, AWS_HOSTS);
          return (
            <li key={item.id}>
              <time dateTime={item.date}>{monthDay(item.date)}</time>
              <div>
                {href ? <a href={href} target="_blank" rel="noopener noreferrer">{item.title[lang]}</a> : <span className="title">{item.title[lang]}</span>}
                {name && <small>{name}</small>}
              </div>
            </li>
          );
        })}
        <li>
          <span />
          <Link className="more" href={sectionHref(lang, year, "whats-new")}>{t.newsAll}</Link>
        </li>
      </ul>
    </section>
  );
}
