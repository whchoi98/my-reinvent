"use client";

import { useId, useMemo, useState, useSyncExternalStore } from "react";

import { FACETS, type FacetName, type Filters, activeCount, facetCounts, toggleFacet } from "@/lib/filters";
import { count } from "@/lib/format";
import { FIND_OVER, facetName, listOptions } from "@/lib/session-list";
import type { Text } from "@/lib/text";
import type { IndexFile } from "@/lib/types";

const WIDE = "(min-width: 981px)";
const OPEN_FIRST: FacetName[] = ["day", "topic", "level"];

function subscribeWide(listener: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** Whether the screen is wide enough to keep the panel open beside the results. Read in the browser only. */
function useWide(): boolean {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => true);
}

/** A visible count of chosen values, read out as "n chosen". Nothing when none is chosen. */
function Chosen({ n, t }: { n: number; t: Text }) {
  if (n === 0) return null;
  return (
    <span className="n">
      <span aria-hidden="true">{n}</span>
      <span className="sr">{t.nChosen(n)}</span>
    </span>
  );
}

type Props = { index: IndexFile; filters: Filters; pins: ReadonlySet<string>; t: Text; onChange: (next: Filters) => void };

/**
 * Two flags, then one group per facet that has options. Counts are worked out for open groups only.
 * On a narrow screen the whole panel folds into one <details>, closed at first.
 */
export function FilterPanel({ index, filters, pins, t, onChange }: Props) {
  const id = useId();
  const wide = useWide();
  const [panelOpen, setPanelOpen] = useState(false);
  // Day, topic and level start open; the other groups start open only when a value in them is chosen.
  const [open, setOpen] = useState<ReadonlySet<FacetName>>(
    () => new Set([...OPEN_FIRST, ...FACETS.filter((facet) => filters.facets[facet].length > 0)]),
  );
  const [find, setFind] = useState<Partial<Record<FacetName, string>>>({});
  const hasNew = useMemo(() => index.sessions.some((session) => session.newLaunch), [index.sessions]);
  const shown = FACETS.filter((facet) => index.facets[facet].length > 0);
  const showing = wide || panelOpen;
  const counts = useMemo(() => new Map(FACETS.filter((facet) => showing && open.has(facet) && index.facets[facet].length > 0)
    .map((facet) => [facet, facetCounts(index.sessions, filters, pins, facet)])), [index, filters, pins, open, showing]);

  const setGroup = (facet: FacetName, isOpen: boolean) => {
    if (open.has(facet) === isOpen) return;
    const next = new Set(open);
    if (isOpen) next.add(facet);
    else next.delete(facet);
    setOpen(next);
  };

  // A closed narrow panel draws nothing inside, so nothing is counted or listed for it.
  const body = showing && (
    <>
      {hasNew && (
        <div>
          <label className="check">
            <input type="checkbox" checked={filters.newOnly} onChange={(event) => onChange({ ...filters, newOnly: event.target.checked })} />
            {t.onlyNew}
          </label>
        </div>
      )}
      <div>
        <label className="check">
          <input type="checkbox" checked={filters.pinnedOnly} onChange={(event) => onChange({ ...filters, pinnedOnly: event.target.checked })} />
          {t.onlyPinned}
        </label>
      </div>
      {shown.map((facet) => {
        const nameId = `${id}-${facet}`;
        const isOpen = open.has(facet);
        const chosen = filters.facets[facet];
        const options = index.facets[facet];
        const listed = isOpen ? listOptions(options, counts.get(facet) ?? new Map(), find[facet] ?? "") : [];
        return (
          <details key={facet} open={isOpen} onToggle={(event) => setGroup(facet, event.currentTarget.open)}>
            <summary><span id={nameId}>{facetName(t, facet)}</span><Chosen n={chosen.length} t={t} /></summary>
            {isOpen && (
              <div role="group" aria-labelledby={nameId}>
                {options.length > FIND_OVER && (
                  <input className="ffind" type="search" autoComplete="off" placeholder={t.findOption} aria-label={t.findOption}
                    value={find[facet] ?? ""} onChange={(event) => setFind({ ...find, [facet]: event.target.value })} />
                )}
                <ul className="fopts">
                  {listed.map((option) => (
                    <li key={option.id}>
                      <label className={option.count === 0 ? "zero" : undefined}>
                        <input type="checkbox" checked={chosen.includes(option.id)} onChange={() => onChange(toggleFacet(filters, facet, option.id))} />
                        {" "}<span>{option.label}</span>{" "}<span className="n">{count(option.count)}</span>
                      </label>
                    </li>
                  ))}
                  {listed.length === 0 && <li className="meta">{t.missingTitle}</li>}
                </ul>
              </div>
            )}
          </details>
        );
      })}
    </>
  );

  if (wide) return <aside className="panel filters" aria-label={t.filterTitle}>{body}</aside>;
  return (
    <aside aria-label={t.filterTitle}>
      <details className="panel filters" open={panelOpen} onToggle={(event) => setPanelOpen(event.currentTarget.open)}>
        <summary><span>{t.filterTitle}</span><Chosen n={activeCount(filters)} t={t} /></summary>
        {body}
      </details>
    </aside>
  );
}
