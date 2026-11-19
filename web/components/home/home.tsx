"use client";

import { useMemo } from "react";

import { DataState } from "@/components/data-state";
import { type Loaded, useLoad } from "@/lib/data";
import { makeLabels } from "@/lib/labels";
import { EVENTS, type Lang, type Year, indexUrl, newsIndexUrl } from "@/lib/site";
import { text } from "@/lib/text";
import type { IndexFile, NewsIndexFile } from "@/lib/types";

import { Hero } from "./hero";
import { Keynotes } from "./keynotes";
import { PickPanel } from "./pick-panel";
import { TopicsNews } from "./topics-news";

/** The home screen of one year. Both files (the session list and the What's New index) come from /data on the same origin after the page loads. */
export function Home({ lang, year }: { lang: Lang; year: Year }) {
  const list = useLoad<IndexFile>(indexUrl(year, lang));
  const news = useLoad<NewsIndexFile>(newsIndexUrl(year));
  return (
    // The hero holds the page's h1, so it is part of <main>; "flush" drops the top padding the hero does not want.
    <main id="main" className="flush">
      <Hero lang={lang} year={year} index={list.state.status === "ready" ? list.state.data : null} />
      <div className="wrap">
        <DataState state={list.state} retry={list.retry} lang={lang}>
          {(index) => <Body index={index} news={news.state} lang={lang} year={year} />}
        </DataState>
      </div>
    </main>
  );
}

function Body({ index, news, lang, year }: { index: IndexFile; news: Loaded<NewsIndexFile>; lang: Lang; year: Year }) {
  const t = text(lang);
  const label = useMemo(() => makeLabels(index.facets), [index.facets]);
  return (
    <>
      {EVENTS[year].hasSchedule
        ? <PickPanel index={index} lang={lang} year={year} label={label} />
        : <Keynotes index={index} lang={lang} year={year} label={label} />}
      <TopicsNews index={index} news={news} lang={lang} year={year} />
      <p className="meta">{t.dataDate(index.generatedAt.slice(0, 10))}</p>
    </>
  );
}
