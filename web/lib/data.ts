"use client";

import { useCallback, useEffect, useState } from "react";

import { type FacetName, facetValues } from "./filters";
import type { IndexSession, Option } from "./types";

export class NotFoundError extends Error {}

const cache = new Map<string, Promise<unknown>>();

/** One request per address for the life of the page. The bucket answers 403 for a missing file. */
export function load<T>(url: string): Promise<T> {
  const cached = cache.get(url) as Promise<T> | undefined;
  if (cached) return cached;
  const pending = fetch(url).then((response) => {
    if (response.status === 403 || response.status === 404) throw new NotFoundError(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.json() as Promise<T>;
  });
  cache.set(url, pending);
  // A failed request is forgotten so a retry asks again, unless a newer request already took its place.
  pending.catch(() => { if (cache.get(url) === pending) cache.delete(url); });
  return pending;
}

export type Loaded<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "missing" } | { status: "failed" };

const LOADING = { status: "loading" } as const;

/**
 * The state of one address. The state is stored with the address it belongs to, so when `url` changes
 * the hook reports "loading" at once instead of the previous address's data. `null` fetches nothing.
 */
export function useLoad<T>(url: string | null): { state: Loaded<T>; retry: () => void } {
  const [entry, setEntry] = useState<{ url: string; state: Loaded<T> } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    setEntry({ url, state: LOADING });
    load<T>(url).then(
      (data) => { if (!cancelled) setEntry({ url, state: { status: "ready", data } }); },
      (error) => { if (!cancelled) setEntry({ url, state: { status: error instanceof NotFoundError ? "missing" : "failed" } }); },
    );
    return () => { cancelled = true; };
  }, [url, attempt]);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { state: url !== null && entry?.url === url ? entry.state : LOADING, retry };
}

export type Counted = Option & { count: number };

/** The options of one facet with the number of sessions that carry each, most first; ties keep the facet order. */
export function byCount(sessions: IndexSession[], options: Option[], facet: FacetName): Counted[] {
  const counts = new Map<string, number>();
  for (const session of sessions) {
    for (const value of facetValues(session, facet)) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return options
    .map((option) => ({ ...option, count: counts.get(option.id) ?? 0 }))
    .sort((a, b) => b.count - a.count);
}
