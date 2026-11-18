"use client";

import { useEffect, useRef } from "react";

import { clock } from "@/lib/format";
import { insidePath } from "@/lib/safe-url";
import type { Text } from "@/lib/text";
import type { SessionDetail } from "@/lib/types";

type Video = NonNullable<SessionDetail["video"]>;
type Props = { video: Video; title: string; playAt: number | null; playKey: number; onPlay: (sec: number) => void; t: Text };

/** Only an image of the site's /img/ folder may be the poster, so nothing reaches YouTube before the visitor presses play. */
function posterOf(thumb: string | null | undefined): string | null {
  return thumb ? insidePath(thumb, "/img/") : null;
}

/**
 * The stored thumbnail with a play button. The YouTube frame is created only after a press; `playKey`
 * changes on every press, so choosing the same chapter again starts it over.
 */
export function VideoBox({ video, title, playAt, playKey, onPlay, t }: Props) {
  const poster = posterOf(video.thumb);
  const frame = useRef<HTMLIFrameElement>(null);
  // The play button is gone once the frame appears; give its focus to the frame once per press.
  useEffect(() => {
    if (playAt !== null && document.activeElement === document.body) frame.current?.focus();
    // Only a new press moves focus, not a re-render.
  }, [playKey]);
  return (
    <div className="video" id="video">
      {playAt === null ? (
        <div className="poster" style={{ backgroundImage: poster ? `url(${JSON.stringify(poster)})` : undefined }}>
          <button type="button" className="btn btn-primary play" onClick={() => onPlay(0)}>
            <svg viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><path d="M3 1.5v11l9-5.5-9-5.5Z" /></svg>
            {t.play} <span className="mono">{clock(video.durationSec)}</span>
          </button>
        </div>
      ) : (
        <iframe
          key={playKey}
          ref={frame}
          title={title}
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.id)}?autoplay=1&start=${playAt}`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      )}
    </div>
  );
}
