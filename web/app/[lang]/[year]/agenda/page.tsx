import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AgendaView } from "@/components/agenda/agenda";
import { isLang, toYear } from "@/lib/site";
import { text } from "@/lib/text";

type Props = { params: Promise<{ lang: string; year: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  return isLang(lang) ? { title: text(lang).agendaTitle } : {};
}

export default async function AgendaPage({ params }: Props) {
  const { lang, year: value } = await params;
  const year = toYear(value);
  if (!isLang(lang) || year === null) notFound();
  return <AgendaView lang={lang} year={year} />;
}
