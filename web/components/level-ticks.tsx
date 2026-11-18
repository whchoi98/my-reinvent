"use client";

import type { Text } from "@/lib/text";

const TICKS = [1, 2, 3, 4, 5];

/** Five ticks, one per hundred: 300 lights three. */
export function LevelTicks({ level, t }: { level: number; t: Text }) {
  const on = Math.round(level / 100);
  return (
    <div className="lv" role="img" aria-label={`${t.fLevel} ${level}`}>
      {TICKS.map((tick) => <i key={tick} className={tick <= on ? "on" : undefined} />)}
      <span>{level}</span>
    </div>
  );
}
