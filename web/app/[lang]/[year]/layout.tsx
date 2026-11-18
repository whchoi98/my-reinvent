import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { YEARS, toYear } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return YEARS.map((year) => ({ year: String(year) }));
}

export default async function YearLayout({ children, params }: { children: ReactNode; params: Promise<{ year: string }> }) {
  const { year } = await params;
  if (toYear(year) === null) notFound();
  return children;
}
