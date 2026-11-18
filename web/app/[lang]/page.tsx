import { notFound } from "next/navigation";

import { TEXT, YEARS, isLang } from "@/lib/site";

import { SessionCount } from "./session-count";

export default async function Home({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const text = TEXT[lang];
  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: "48px 16px" }}>
      <h1>{text.title}</h1>
      <p>{text.notice}</p>
      <ul>
        {YEARS.map((year) => (
          <li key={year}>
            re:Invent {year}: <SessionCount year={year} lang={lang} />
          </li>
        ))}
      </ul>
    </main>
  );
}
