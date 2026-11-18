import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { WhatsNewView } from "@/components/whatsnew/whats-new";
import { isLang, toYear } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  return { title: "What's New" };
}

export default async function WhatsNewPage({ params }: { params: Promise<{ lang: string; year: string }> }) {
  const { lang, year: value } = await params;
  const year = toYear(value);
  if (!isLang(lang) || year === null) notFound();
  return <WhatsNewView lang={lang} year={year} />;
}
