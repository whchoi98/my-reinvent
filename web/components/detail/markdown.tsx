import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { awsHref, insidePath } from "@/lib/safe-url";

const SEEK = /^#t=(\d+)$/;

const SITE_PREFIXES = ["/ko/", "/en/"];

/** A plain path of this site under a language, otherwise null. */
function sitePath(href: string | undefined): string | null {
  if (!href) return null;
  for (const prefix of SITE_PREFIXES) {
    const path = insidePath(href, prefix);
    if (path) return path;
  }
  return null;
}

/**
 * A write-up in Markdown. Raw HTML is not rendered, images come only from /img/, and only time links are
 * links. With `insideLinks`, plain paths under /ko/ and /en/ also become links; with `awsLinks`, https links to
 * aws.amazon.com and docs.aws.amazon.com open in a new tab. Any other link stays text.
 */
export function Markdown({ source, onSeek, insideLinks = false, awsLinks = false }: { source: string; onSeek?: (sec: number) => void; insideLinks?: boolean; awsLinks?: boolean }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a({ href, children }) {
            const seek = SEEK.exec(href ?? "");
            if (seek) {
              const sec = Number(seek[1]);
              if (!onSeek) return <span>{children}</span>;
              return <button type="button" className="seek" data-seek={sec} onClick={() => onSeek(sec)}>{children}</button>;
            }
            const path = insideLinks ? sitePath(href) : null;
            if (path) return <Link href={path}>{children}</Link>;
            const aws = awsLinks ? awsHref(href) : null;
            if (aws) return <a href={aws} target="_blank" rel="noopener noreferrer">{children}</a>;
            // The write-ups are generated: only time links (and, when asked, paths of this site) may become links.
            return <span>{children}</span>;
          },
          img({ src, alt }) {
            const path = typeof src === "string" ? insidePath(src, "/img/") : null;
            if (!path) return null;
            return <img src={path} alt={alt ?? ""} loading="lazy" decoding="async" />;
          },
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
