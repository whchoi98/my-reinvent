"use client";

import type { Year } from "@/lib/site";
import type { Text } from "@/lib/text";
import { usePins } from "@/lib/use-stored";

/** The accessible name is the title followed by the visible label, so it always contains what is shown. */
export function PinButton({ year, sessionKey, title, t }: { year: Year; sessionKey: string; title: string; t: Text }) {
  const { pins, toggle } = usePins(year);
  const pinned = pins.has(sessionKey);
  return (
    <button type="button" className="pin" aria-pressed={pinned} onClick={() => toggle(sessionKey)}>
      <svg viewBox="0 0 14 14" fill={pinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M3.5 1.5h7v11L7 9.8l-3.5 2.7v-11Z" />
      </svg>
      <span className="sr">{`${title} `}</span>
      {pinned ? t.pinned : t.pin}
    </button>
  );
}
