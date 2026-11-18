import { flushQueryState } from "@/lib/use-query-state";

/**
 * Next.js calls this when the router starts to leave a page, before it writes the history. A list or
 * What's New screen may still have an address change waiting (see use-query-state.ts); writing it now
 * keeps the entry the visitor leaves up to date, and a write that came later, while the router is on its
 * way, would make the router give up the navigation. Back and forward have already moved the address,
 * so nothing is written for them.
 */
export function onRouterTransitionStart(_url: string, navigationType: "push" | "replace" | "traverse"): void {
  if (navigationType !== "traverse") flushQueryState();
}
