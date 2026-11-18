import { notFound } from "next/navigation";

import { YEARS, isLang } from "@/lib/site";
import { text } from "@/lib/text";

import { SessionCount } from "./session-count";

export default async function Home({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const t = text(lang);
  return (
    <main>
      <div className="wrap">
        <h1>{t.title}</h1>
        <p>{t.foot1}</p>
        <ul>
          {YEARS.map((year) => (
            <li key={year}>
              re:Invent {year}: <SessionCount year={year} lang={lang} />
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
