"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

import type { Prefs } from "./recommend";
import type { Year } from "./site";
import { parsePins, parsePrefs } from "./stored";

const CHANGED = "ri:store";
const memory = new Map<string, string>();  // used when the browser blocks storage

function subscribe(listener: () => void): () => void {
  window.addEventListener("storage", listener);
  window.addEventListener(CHANGED, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(CHANGED, listener);
  };
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string): void {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage may be blocked; the value stays in memory for this visit
  }
  window.dispatchEvent(new Event(CHANGED));
}

function useRaw(key: string): string | null {
  return useSyncExternalStore(subscribe, () => read(key), () => null);
}

export function usePrefs(): [Prefs, (next: Prefs) => void] {
  const raw = useRaw("ri.prefs");
  const prefs = useMemo(() => parsePrefs(raw), [raw]);
  return [prefs, useCallback((next: Prefs) => write("ri.prefs", JSON.stringify(next)), [])];
}

export function usePins(year: Year): { pins: ReadonlySet<string>; toggle: (key: string) => void } {
  const storageKey = `ri.pins.${year}`;
  const raw = useRaw(storageKey);
  const pins = useMemo(() => new Set(parsePins(raw)), [raw]);
  const toggle = useCallback((key: string) => {
    const next = new Set(parsePins(read(storageKey)));
    if (next.has(key)) next.delete(key);
    else next.add(key);
    write(storageKey, JSON.stringify([...next]));
  }, [storageKey]);
  return { pins, toggle };
}

/** Whether the agenda fills free time with recommended sessions. On unless switched off. */
export function useFill(): [boolean, (next: boolean) => void] {
  const raw = useRaw("ri.fill");
  return [raw !== "0", useCallback((next: boolean) => write("ri.fill", next ? "1" : "0"), [])];
}
