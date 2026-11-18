import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SessionDetailView } from "@/components/detail/session-detail";
import { KEY_PATTERN, isLang, toYear } from "@/lib/site";

type Params = Promise<{ lang: string; year: string; key: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { year, key } = await params;
  // A video without a session code has a key like "2025-yt-<videoId>"; the video id is no title.
  const code = key.slice(5);
  return { title: code.startsWith("yt-") ? `re:Invent ${year}` : code };
}

/** A shell for one session; the session file is fetched in the browser. */
export default async function SessionPage({ params }: { params: Params }) {
  const { lang, year: value, key } = await params;
  const year = toYear(value);
  if (!isLang(lang) || year === null || !KEY_PATTERN.test(key) || !key.startsWith(`${year}-`)) notFound();
  return <SessionDetailView lang={lang} year={year} sessionKey={key} />;
}
