"use client";

import { useCallback, useEffect, useState } from "react";

/** The most rows a remembered number brings back at once. */
export const MAX_REMEMBERED_ROWS = 600;

/** A remembered row count: a whole number above one page, at most the cap; anything else is one page. */
export function parseRows(raw: string | null, page: number): number {
  const rows = Number(raw);
  return raw !== null && Number.isInteger(rows) && rows > page ? Math.min(rows, MAX_REMEMBERED_ROWS) : page;
}

function remembered(key: string, page: number): number {
  try {
    return parseRows(window.sessionStorage.getItem(key), page);
  } catch {
    return page;
  }
}

function remember(key: string, rows: number): void {
  try {
    window.sessionStorage.setItem(key, String(rows));
  } catch {
    // Storage may be blocked; coming back then starts at one page.
  }
}

function forget(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Nothing was stored then.
  }
}

type Paging = { scope: string; ready: boolean; limit: number; byVisitor: boolean };

/**
 * The number of rows a list shows: one page at first and one more per "show more". The number is kept in
 * sessionStorage per address (`<prefix>:<pathname><search>`), so a list that comes back to an address,
 * such as back from a session, starts from what was shown there. A change the visitor makes (`changed()`,
 * called in the same event as the change) starts again at one page and forgets the number of the address
 * it leaves. `address` is null until the screen has read its address.
 */
export function usePaging(prefix: string, address: string | null, scope: string, page: number): {
  limit: number; more: () => void; changed: () => void;
} {
  const ready = address !== null;
  // A list drawn only once its data is in may already know its address when it mounts.
  const [paging, setPaging] = useState<Paging>(() => ({
    scope, ready, limit: address !== null ? remembered(`${prefix}:${address}`, page) : page, byVisitor: false,
  }));
  let limit = paging.limit;
  if (paging.scope !== scope || paging.ready !== ready) {
    // Rows that come with an address are the remembered ones; a change by the visitor starts at one page.
    limit = ready && !paging.byVisitor ? remembered(`${prefix}:${address}`, page) : page;
    setPaging({ scope, ready, limit, byVisitor: false });
  } else if (paging.byVisitor) {
    // The visitor's change kept the rows (another view, say).
    setPaging({ ...paging, byVisitor: false });
  }
  useEffect(() => {
    if (address !== null && limit > page) remember(`${prefix}:${address}`, limit);
  }, [prefix, address, limit, page]);
  const more = useCallback(() => setPaging((current) => ({ ...current, limit: current.limit + page })), [page]);
  const changed = useCallback(() => {
    if (address !== null) forget(`${prefix}:${address}`);
    setPaging((current) => ({ ...current, byVisitor: true }));
  }, [prefix, address]);
  return { limit, more, changed };
}
