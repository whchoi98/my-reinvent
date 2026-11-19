"use client";

import { useCallback, useEffect, useState } from "react";

import { type FacetName, facetValues } from "./filters";
import type { IndexSession, Option } from "./types";

export class NotFoundError extends Error {}

/** A request still running after this long is given up, so the screen offers a retry. */
export const REQUEST_TIMEOUT_MS = 25_000;

const cache = new Map<string, Promise<unknown>>();
// The data of each address that arrived, so a screen that mounts again starts with it instead of a loading frame.
const resolved = new Map<string, unknown>();

async function fetchJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (response.status === 403 || response.status === 404) throw new NotFoundError(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    // The body counts toward the time too: the signal also stops a body that stalls.
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** One request per address for the life of the page. The bucket answers 403 for a missing file. */
export function load<T>(url: string): Promise<T> {
  const cached = cache.get(url) as Promise<T> | undefined;
  if (cached) return cached;
  const pending = fetchJson<T>(url);
  cache.set(url, pending);
  pending.then(
    (data) => { if (cache.get(url) === pending) resolved.set(url, data); },
    // A failed request is forgotten so a retry asks again, unless a newer request already took its place.
    () => { if (cache.get(url) === pending) cache.delete(url); },
  );
  return pending;
}

export type Loaded<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "missing" } | { status: "failed" };

type Entry<T> = { url: string; state: Loaded<T> };

const LOADING = { status: "loading" } as const;

/** The entry of an address whose data is already here, or null. */
function arrived<T>(url: string | null): Entry<T> | null {
  return url !== null && resolved.has(url) ? { url, state: { status: "ready", data: resolved.get(url) as T } } : null;
}

/**
 * The state of one address. The state is stored with the address it belongs to, so when `url` changes
 * the hook reports "loading" at once instead of the previous address's data. Data that already arrived
 * is ready on the first render. `null` fetches nothing.
 */
export function useLoad<T>(url: string | null): { state: Loaded<T>; retry: () => void } {
  const [entry, setEntry] = useState<Entry<T> | null>(() => arrived<T>(url));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    const done = arrived<T>(url);
    if (done) {
      setEntry((current) => (current?.url === url && current.state.status === "ready" ? current : done));
      return;
    }
    let cancelled = false;
    setEntry({ url, state: LOADING });
    load<T>(url).then(
      (data) => { if (!cancelled) setEntry({ url, state: { status: "ready", data } }); },
      (error) => { if (!cancelled) setEntry({ url, state: { status: error instanceof NotFoundError ? "missing" : "failed" } }); },
    );
    return () => { cancelled = true; };
  }, [url, attempt]);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const state = url === null ? LOADING : entry?.url === url ? entry.state : (arrived<T>(url)?.state ?? LOADING);
  return { state, retry };
}

type AllEntry<R> = { key: string; state: Loaded<R> };

function arrivedAll<T>(urls: string[]): Loaded<T[]> | null {
  return urls.every((url) => resolved.has(url)) ? { status: "ready", data: urls.map((url) => resolved.get(url) as T) } : null;
}

/** The state of the answers of several addresses: ready in order, else "missing" if one is not there, else "failed". */
export function settleAll<T>(results: PromiseSettledResult<T>[]): Loaded<T[]> {
  const failed = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failed.length === 0) return { status: "ready", data: results.map((result) => (result as PromiseFulfilledResult<T>).value) };
  return { status: failed.some((result) => result.reason instanceof NotFoundError) ? "missing" : "failed" };
}

/** Like settleAll, but an address that is missing or failed is a null entry and the rest stays: always ready. */
export function settleSome<T>(results: PromiseSettledResult<T>[]): Loaded<(T | null)[]> {
  return { status: "ready", data: results.map((result) => (result.status === "fulfilled" ? result.value : null)) };
}

/**
 * The shared body of useLoadAll and useLoadSome. `settle` turns the answers into a state; data that already
 * arrived is a list of values, which both result types accept.
 */
function useLoadMany<T, R extends (T | null)[]>(
  urls: string[], settle: (results: PromiseSettledResult<T>[]) => Loaded<R>,
): { state: Loaded<R>; retry: () => void } {
  const key = urls.join("\n");
  const arrivedState = (list: string[]) => arrivedAll<T>(list) as Loaded<R> | null;
  const [entry, setEntry] = useState<AllEntry<R> | null>(() => {
    const done = arrivedState(urls);
    return done ? { key, state: done } : null;
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const list = key ? key.split("\n") : [];
    const done = arrivedState(list);
    if (done) {
      setEntry({ key, state: done });
      return;
    }
    let cancelled = false;
    setEntry({ key, state: LOADING });
    Promise.allSettled(list.map((url) => load<T>(url))).then((results) => {
      if (cancelled) return;
      setEntry({ key, state: settle(results) });
    });
    return () => { cancelled = true; };
    // `settle` is a fixed function of the caller.
  }, [key, attempt]);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const state = entry?.key === key ? entry.state : (arrivedState(urls) ?? LOADING);
  return { state, retry };
}

/**
 * The state of several addresses at once, in the order given. It is ready when every address is here,
 * "missing" when one is not there, "failed" when one failed. Like useLoad, a new list of addresses reports
 * "loading" at once, and an empty list is ready with no data.
 */
export function useLoadAll<T>(urls: string[]): { state: Loaded<T[]>; retry: () => void } {
  return useLoadMany<T, T[]>(urls, settleAll);
}

/**
 * Like useLoadAll, but an address that is missing or failed is a null entry: ready once all have settled,
 * never "missing" or "failed".
 */
export function useLoadSome<T>(urls: string[]): { state: Loaded<(T | null)[]> } {
  const { state } = useLoadMany<T, (T | null)[]>(urls, settleSome);
  return { state };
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
