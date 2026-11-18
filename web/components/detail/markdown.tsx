import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { insidePath } from "@/lib/safe-url";

const SEEK = /^#t=(\d+)$/;

/** A write-up in Markdown. Raw HTML in the source is not rendered; images come only from the site's /img/ folder. */
export function Markdown({ source, onSeek }: { source: string; onSeek?: (sec: number) => void }) {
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
            if (href && /^(https?:)?\/\//.test(href)) {
              return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
            }
            return <a href={href}>{children}</a>;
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
