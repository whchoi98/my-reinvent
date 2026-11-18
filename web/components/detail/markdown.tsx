import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { insidePath } from "@/lib/safe-url";

const SEEK = /^#t=(\d+)$/;

/** A write-up in Markdown. Raw HTML is not rendered, images come only from /img/, and only time links are links. */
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
            // The write-ups are generated: only time links may become links.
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
