"use client";

import { useMemo } from "react";

import { type Agenda, buildAgenda } from "./agenda";
import { rank } from "./recommend";
import type { Year } from "./site";
import type { IndexFile } from "./types";
import { useFill, usePins, usePrefs } from "./use-stored";

/**
 * The visitor's agenda for a year, from the pins, the preferences and the fill setting stored in this
 * browser. The agenda page and the route on the map both use it, so they show the same days. Null until the
 * index is there.
 */
export function useAgenda(index: IndexFile | null, year: Year): Agenda | null {
  const { pins } = usePins(year);
  const [prefs] = usePrefs();
  const [fill] = useFill();
  const ranked = useMemo(() => (index ? rank(index.sessions, prefs) : []), [index, prefs]);
  return useMemo(() => (index ? buildAgenda(index.sessions, { pins, ranked, fill }) : null), [index, pins, ranked, fill]);
}
