import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SessionList } from "@/components/sessions/session-list";
import { isLang, toYear } from "@/lib/site";
import { text } from "@/lib/text";

type Props = { params: Promise<{ lang: string; year: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, year: value } = await params;
  const year = toYear(value);
  if (!isLang(lang) || year === null) return {};
  return { title: text(lang).listTitle(year) };
}

/** A static shell; the list loads its index in the browser and keeps its filters in the query string. */
export default async function SessionsPage({ params }: Props) {
  const { lang, year: value } = await params;
  const year = toYear(value);
  if (!isLang(lang) || year === null) notFound();
  return <SessionList lang={lang} year={year} />;
}
