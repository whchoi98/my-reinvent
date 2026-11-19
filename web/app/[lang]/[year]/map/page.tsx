import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { VenueMapView } from "@/components/map/venue-map";
import { isLang, toYear } from "@/lib/site";
import { text } from "@/lib/text";

type Props = { params: Promise<{ lang: string; year: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, year: value } = await params;
  if (!isLang(lang) || toYear(value) === null) return {};
  return { title: text(lang).mapTitle };
}

/** A static shell; the map is drawn here, the session counts load in the browser, the choices live in the query string. */
export default async function MapPage({ params }: Props) {
  const { lang, year: value } = await params;
  const year = toYear(value);
  if (!isLang(lang) || year === null) notFound();
  return <VenueMapView lang={lang} year={year} />;
}
