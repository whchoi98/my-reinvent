"use client";

import { useCallback, useEffect, useState } from "react";

import { type FacetName, facetValues } from "./filters";
import type { IndexSession, Option } from "./types";

export class NotFoundError extends Error {}

const cache = new Map<string, Promise<unknown>>();

/** One request per address for the life of the page. The bucket answers 403 for a missing file. */
export function load<T>(url: string): Promise<T> {
  let pending = cache.get(url) as Promise<T> | undefined;
  if (!pending) {
    pending = fetch(url).then((response) => {
      if (response.status === 403 || response.status === 404) throw new NotFoundError(url);
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return response.json() as Promise<T>;
    });
    pending.catch(() => cache.delete(url));
    cache.set(url, pending);
  }
  return pending;
}

export type Loaded<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "missing" } | { status: "failed" };

export function useLoad<T>(url: string | null): { state: Loaded<T>; retry: () => void } {
  const [state, setState] = useState<Loaded<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    setState({ status: "loading" });
    load<T>(url).then(
      (data) => { if (!cancelled) setState({ status: "ready", data }); },
      (error) => { if (!cancelled) setState({ status: error instanceof NotFoundError ? "missing" : "failed" }); },
    );
    return () => { cancelled = true; };
  }, [url, attempt]);
  return { state, retry: useCallback(() => setAttempt((value) => value + 1), []) };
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
