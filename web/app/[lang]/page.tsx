import { notFound } from "next/navigation";

import { Home } from "@/components/home/home";
import { DEFAULT_YEAR, isLang } from "@/lib/site";

export default async function HomePage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  return <Home lang={lang} year={DEFAULT_YEAR} />;
}
