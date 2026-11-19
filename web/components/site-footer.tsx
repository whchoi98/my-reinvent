import type { Lang } from "@/lib/site";
import { text } from "@/lib/text";

import { DataStatus } from "./data-status";

const SOURCES = {
  catalog: "https://registration.awsevents.com/flow/awsevents/reinvent2026/eventcatalog/page/eventcatalog",
  youtube: "https://www.youtube.com/@AWSEventsChannel",
  news: "https://aws.amazon.com/new/",
};

export function SiteFooter({ lang }: { lang: Lang }) {
  const t = text(lang);
  const links: [string, string][] = [
    [SOURCES.catalog, t.srcCatalog],
    [SOURCES.youtube, t.srcYoutube],
    [SOURCES.news, t.srcNews],
  ];
  return (
    <footer className="foot">
      <div className="wrap">
        <p>{t.foot1}</p>
        <DataStatus lang={lang} />
        <ul>
          {links.map(([href, label]) => (
            <li key={href}>
              <a href={href} target="_blank" rel="noopener noreferrer">
                {label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </footer>
  );
}
