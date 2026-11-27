"use client";

import { useCallback, useEffect, useState } from "react";

import { type FacetName, facetValues } from "./filters";
import type { IndexSession, Option } from "./types";

export class NotFoundError extends Error {}

/** A request still running after this long is given up, so the screen offers a retry. */
export const REQUEST_TIMEOUT_MS = 25_000;

/** A page left alone this long reads its files again when it comes back to the front. As long as the files' max-age. */
export const RECHECK_AFTER_MS = 5 * 60_000;

const cache = new Map<string, Promise<unknown>>();
// The data of each address that arrived, so a screen that mounts again starts with it instead of a loading frame.
const resolved = new Map<string, unknown>();
// What tells the file of each of those addresses from a newer one, null when the answer carried nothing of the kind.
const tags = new Map<string, string | null>();
// The screens that show an address now; they are told when a newer file takes its place.
const watchers = new Map<string, Set<() => void>>();

/** The same mark the service worker compares (public/sw.js): the etag, else the time of the last change. */
const tagOf = (response: Response): string | null => response.headers.get("etag") || response.headers.get("last-modified");

/** What `read` makes of the answer of an address, within the time limit. The bucket answers 403 for a missing file. */
async function request<R>(url: string, read: (response: Response) => Promise<R>): Promise<R> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (response.status === 403 || response.status === 404) throw new NotFoundError(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    // The body counts toward the time too: the signal also stops a body that stalls.
    return await read(response);
  } finally {
    clearTimeout(timer);
  }
}

/** One request per address, until `refresh` or `recheck` asks again. */
export function load<T>(url: string): Promise<T> {
  const cached = cache.get(url) as Promise<T> | undefined;
  if (cached) return cached;
  const pending: Promise<T> = request(url, async (response) => ({ data: (await response.json()) as T, tag: tagOf(response) }))
    .then(({ data, tag }) => {
      if (cache.get(url) === pending) {
        resolved.set(url, data);
        tags.set(url, tag);
      }
      return data;
    });
  cache.set(url, pending);
  // A failed request is forgotten so a retry asks again, unless a newer request already took its place.
  pending.catch(() => { if (cache.get(url) === pending) cache.delete(url); });
  return pending;
}

/** Calls `listener` each time a newer file takes the place of the data of `url`. Returns the undo. */
export function watch(url: string, listener: () => void): () => void {
  const listeners = watchers.get(url) ?? new Set<() => void>();
  watchers.set(url, listeners);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && watchers.get(url) === listeners) watchers.delete(url);
  };
}

/**
 * Reads again an address the page holds. Another file than the one it holds takes its place and the screens
 * that show it are told; the same file, a failed request and an address never loaded change nothing.
 * A load that is still on its way is waited for: the worker can name a large file before the page has read
 * its stored copy, and that notice must not be lost.
 */
export async function refresh(url: string): Promise<void> {
  try {
    await cache.get(url);
  } catch {
    return; // the load failed: the screen offers its own retry
  }
  if (!resolved.has(url)) return;
  try {
    const file = await request(url, async (response) => {
      const tag = tagOf(response);
      if (tag !== null && tag === tags.get(url)) {
        void response.body?.cancel().catch(() => undefined);
        return null;
      }
      return { data: (await response.json()) as unknown, tag };
    });
    if (file === null || !resolved.has(url)) return; // the same file, or the address was forgotten meanwhile
    cache.set(url, Promise.resolve(file.data));
    resolved.set(url, file.data);
    tags.set(url, file.tag);
    for (const listener of [...(watchers.get(url) ?? [])]) listener();
  } catch {
    // The network is down or the file is gone: the screens keep what they have.
  }
}

/** Reads again what the screens show now. What no screen shows is forgotten, so its next use asks. */
export async function recheck(): Promise<void> {
  const shown: string[] = [];
  for (const url of [...resolved.keys()]) {
    if (watchers.has(url)) {
      shown.push(url);
    } else {
      cache.delete(url);
      resolved.delete(url);
      tags.delete(url);
    }
  }
  await Promise.all(shown.map(refresh));
}

/**
 * Keeps an open page current; without it a page shows what it read first for as long as it lives. Three
 * things make it read again:
 * - the service worker answers a data file from its stored copy and names the address when the network then
 *   gave another file (public/sw.js);
 * - the page comes back to the front after RECHECK_AFTER_MS, as an installed app does when it is opened again;
 * - a new service worker replaces the one that answered this page (a deploy): the old one may have given old copies.
 * Returns the undo.
 */
export function keepFresh(): () => void {
  let checked = Date.now();
  const again = () => {
    checked = Date.now();
    void recheck();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible" && Date.now() - checked >= RECHECK_AFTER_MS) again();
  };
  const onMessage = (event: Event) => {
    const message = (event as MessageEvent<{ type?: unknown; path?: unknown } | null>).data;
    if (message && typeof message === "object" && message.type === "data" && typeof message.path === "string") void refresh(message.path);
  };
  document.addEventListener("visibilitychange", onVisible);
  let worker: ServiceWorkerContainer | undefined;
  try {
    // Reading navigator.serviceWorker itself throws in some browsers when site data is blocked.
    worker = navigator.serviceWorker;
    worker?.addEventListener("message", onMessage);
    // Not for the first worker of a page: that page had none before and read the network itself.
    if (worker?.controller) worker.addEventListener("controllerchange", again);
  } catch {
    worker = undefined; // The site works without the service worker.
  }
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    worker?.removeEventListener("message", onMessage);
    worker?.removeEventListener("controllerchange", again);
  };
}

export type Loaded<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "missing" } | { status: "failed" };

type Entry<T> = { url: string; state: Loaded<T> };

const LOADING = { status: "loading" } as const;

/** The entry of an address whose data is already here, or null. */
function arrived<T>(url: string | null): { url: string; state: { status: "ready"; data: T } } | null {
  return url !== null && resolved.has(url) ? { url, state: { status: "ready", data: resolved.get(url) as T } } : null;
}

/**
 * The state of one address. The state is stored with the address it belongs to, so when `url` changes
 * the hook reports "loading" at once instead of the previous address's data. Data that already arrived
 * is ready on the first render, and a newer file that takes its place later (see `refresh`) is shown as
 * soon as it is here. `null` fetches nothing.
 */
export function useLoad<T>(url: string | null): { state: Loaded<T>; retry: () => void } {
  const [entry, setEntry] = useState<Entry<T> | null>(() => arrived<T>(url));
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const stop = watch(url, () => {
      const newer = arrived<T>(url);
      if (!cancelled && newer) setEntry(newer);
    });
    const done = arrived<T>(url);
    if (done) {
      setEntry((current) => (current?.url === url && current.state.status === "ready" && current.state.data === done.state.data ? current : done));
    } else {
      setEntry({ url, state: LOADING });
      load<T>(url).then(
        (data) => { if (!cancelled) setEntry({ url, state: { status: "ready", data } }); },
        (error) => { if (!cancelled) setEntry({ url, state: { status: error instanceof NotFoundError ? "missing" : "failed" } }); },
      );
    }
    return () => {
      cancelled = true;
      stop();
    };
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
    let cancelled = false;
    // A newer file that took the place of one of these (see `refresh`): the list is shown again with it.
    const stops = list.map((url) => watch(url, () => {
      const newer = arrivedState(list);
      if (!cancelled && newer) setEntry({ key, state: newer });
    }));
    const done = arrivedState(list);
    if (done) {
      setEntry({ key, state: done });
    } else {
      setEntry({ key, state: LOADING });
      Promise.allSettled(list.map((url) => load<T>(url))).then((results) => {
        if (cancelled) return;
        setEntry({ key, state: settle(results) });
      });
    }
    return () => {
      cancelled = true;
      for (const stop of stops) stop();
    };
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
