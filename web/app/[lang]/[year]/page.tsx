import { notFound } from "next/navigation";

import { Home } from "@/components/home/home";
import { isLang, toYear } from "@/lib/site";

export default async function YearHomePage({ params }: { params: Promise<{ lang: string; year: string }> }) {
  const { lang, year: value } = await params;
  const year = toYear(value);
  if (!isLang(lang) || year === null) notFound();
  return <Home lang={lang} year={year} />;
}
