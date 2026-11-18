"use client";

import Link from "next/link";

import { byCount } from "@/lib/data";
import { count, monthDay } from "@/lib/format";
import { sectionHref } from "@/lib/nav";
import type { Lang, Year } from "@/lib/site";
import { text } from "@/lib/text";
import type { IndexFile, WhatsNewFile } from "@/lib/types";

/** The busiest topics beside the latest What's New items. Without What's New only the topics are drawn. */
export function TopicsNews({ index, news, lang, year }: { index: IndexFile; news: WhatsNewFile | null; lang: Lang; year: Year }) {
  const t = text(lang);
  const sessionsHref = sectionHref(lang, year, "sessions");
  const topics = byCount(index.sessions, index.facets.topic, "topic").slice(0, 8);
  const max = topics[0]?.count || 1;
  const latest = news ? [...news.items].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6) : [];
  const category = (id: string | undefined) => news?.categories.find((item) => item.id === id)?.label[lang] ?? "";
  return (
    <div className="section cols">
      <section aria-labelledby="tp-h">
        <div className="section-head">
          <h2 id="tp-h">{t.topicsTitle}</h2>
          <Link className="more" href={sessionsHref}>{t.topicsAll(index.facets.topic.length)}</Link>
        </div>
        <ol className="panel rank">
          {topics.map((topic) => (
            <li key={topic.id}>
              <Link href={`${sessionsHref}?topic=${encodeURIComponent(topic.id)}`}>
                <span className="rank-name">{topic.label}</span>
                <span className="rank-count">{count(topic.count)}</span>
                <span className="meter"><i style={{ width: `${Math.max(2, Math.round((topic.count / max) * 100))}%` }} /></span>
              </Link>
            </li>
          ))}
        </ol>
      </section>
      {news && (
        <section aria-labelledby="nw-h">
          <div className="section-head">
            <h2 id="nw-h">{t.newsTitle}</h2>
            <p>{t.newsSub(news.items.length)}</p>
          </div>
          <ul className="panel news">
            {latest.map((item) => {
              const name = category(item.categories[0]);
              return (
                <li key={item.id}>
                  <time dateTime={item.date}>{monthDay(item.date)}</time>
                  <div>
                    <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title[lang]}</a>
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
      )}
    </div>
  );
}
