import type { IndexSession } from "./types";

/** Characters a search box takes and an address keeps (the inputs use it as their maxLength). */
export const MAX_QUERY = 100;

/** The first `max` characters, cut between code points so an emoji is never split. */
export function cutText(value: string, max: number): string {
  return [...value].slice(0, max).join("");
}

const cache = new WeakMap<IndexSession, string>();

/** Everything a search word can match, lower-cased. Service slugs are spelled with spaces. */
export function haystack(session: IndexSession): string {
  let found = cache.get(session);
  if (found === undefined) {
    found = [session.code ?? "", session.title, session.oneLine, session.speakers.join(" "),
      session.services.join(" ").replaceAll("-", " ")].join(" ").toLowerCase();
    cache.set(session, found);
  }
  return found;
}

export function words(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
}

export function matchesWords(session: IndexSession, list: string[]): boolean {
  const target = haystack(session);
  return list.every((word) => target.includes(word));
}
