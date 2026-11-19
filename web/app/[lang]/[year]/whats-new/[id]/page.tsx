import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { NewsDetail } from "@/components/whatsnew/news-detail";
import { NEWS_ID, isLang, toYear } from "@/lib/site";

type Params = Promise<{ lang: string; year: string; id: string }>;

export const metadata: Metadata = { title: "What's New" };

/** A shell for one announcement; its file is fetched in the browser. */
export default async function NewsPage({ params }: { params: Params }) {
  const { lang, year: value, id } = await params;
  const year = toYear(value);
  if (!isLang(lang) || year === null || !NEWS_ID.test(id)) notFound();
  return <NewsDetail lang={lang} year={year} id={id} />;
}
