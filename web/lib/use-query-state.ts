"use client";

import { type Dispatch, type SetStateAction, useEffect, useLayoutEffect, useRef, useState } from "react";

/** The address is written this long after the last change; the state itself changes at once. */
export const WRITE_DELAY_MS = 250;

/** The writes of the mounted screens that are still waiting for their delay. */
const waiting = new Set<() => void>();

/**
 * Writes every waiting address change now. A link that copies the query string (the language links)
 * calls it first, and so does the router before it leaves a page (see instrumentation-client.ts).
 */
export function flushQueryState(): void {
  for (const write of [...waiting]) write();
}

type Writer = {
  /** The page this screen belongs to, known after mount. */
  path: string | null;
  /** The query string waiting to be written. */
  wanted: string | null;
  timer: ReturnType<typeof setTimeout> | null;
  schedule: (search: string) => void;
  drop: () => void;
  flush: () => void;
};

function createWriter(): Writer {
  const writer: Writer = {
    path: null,
    wanted: null,
    timer: null,
    schedule(search) {
      if (writer.timer !== null) clearTimeout(writer.timer);
      writer.wanted = search;
      writer.timer = setTimeout(writer.flush, WRITE_DELAY_MS);
      waiting.add(writer.flush);
    },
    drop() {
      if (writer.timer !== null) clearTimeout(writer.timer);
      writer.timer = null;
      writer.wanted = null;
      waiting.delete(writer.flush);
    },
    flush() {
      const search = writer.wanted;
      writer.drop();
      // Once the router is on another page, the address is not this screen's to write.
      if (search === null || window.location.pathname !== writer.path || window.location.search === search) return;
      try {
        window.history.replaceState(null, "", writer.path + search + window.location.hash);
      } catch {
        // Safari refuses more than a hundred calls in thirty seconds; the next change writes the address again.
      }
    },
  };
  return writer;
}

/**
 * State that lives in the query string of the page. The address is read before the first paint after
 * mount (so the server HTML and the first client render agree), and read again when a step of the router
 * or the browser brings another query string to the same page: the header link to the same screen, back
 * and forward. Changes update the state at once and reach the address WRITE_DELAY_MS after the last one,
 * with replaceState. A write still waiting is done at once on pagehide, on unmount, on flushQueryState()
 * and when the router starts to leave the page. The third value tells whether the address was read.
 * `parse` is read once, at mount.
 */
export function useQueryState<T>(
  parse: (search: string) => T,
  serialize: (state: T) => string,
  initial: T,
): [T, Dispatch<SetStateAction<T>>, boolean] {
  const [state, setState] = useState<T>(initial);
  const [read, setRead] = useState(false);
  const [writer] = useState(createWriter);
  // The query string this screen last read or asked for. Replace steps are left alone: they are this
  // screen's own writes, and Next.js repeats each one a little later.
  const known = useRef<string | null>(null);

  useLayoutEffect(() => {
    const path = window.location.pathname;
    writer.path = path;
    const sync = () => {
      // Another page's step (the router may still be on its way out) is not this screen's business.
      if (window.location.pathname !== path) return;
      // The address now belongs to another history entry. A write still waiting was meant for the entry
      // left behind; the router flushed it when it started to leave, so what is left is not written here.
      writer.drop();
      if (window.location.search === known.current) return;
      known.current = window.location.search;
      setState(parse(window.location.search));
    };
    // The event fires inside the router's own commit, so the state change waits for it to finish.
    const onEntry = (event: Event) => {
      if ((event as Event & { navigationType?: string | null }).navigationType !== "replace") queueMicrotask(sync);
    };
    sync();
    setRead(true);
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    navigation?.addEventListener("currententrychange", onEntry);
    window.addEventListener("popstate", sync);
    window.addEventListener("pagehide", writer.flush);
    return () => {
      navigation?.removeEventListener("currententrychange", onEntry);
      window.removeEventListener("popstate", sync);
      window.removeEventListener("pagehide", writer.flush);
      writer.flush();
    };
    // Mount only: `parse` is read once.
  }, [writer]);

  useEffect(() => {
    if (!read) return;
    const search = serialize(state);
    known.current = search;
    if (search === window.location.search) writer.drop();
    else writer.schedule(search);
  }, [state, read, serialize, writer]);

  return [state, setState, read];
}
