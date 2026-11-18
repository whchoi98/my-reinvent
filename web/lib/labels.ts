import type { Facets } from "./types";

export type Labels = (facet: keyof Facets, id: string | number) => string;

/** Display names of tag values, from the facets of an index file. */
export function makeLabels(facets: Facets): Labels {
  const names = new Map<string, string>();
  for (const facet of Object.keys(facets) as (keyof Facets)[]) {
    for (const option of facets[facet]) names.set(`${facet}:${option.id}`, option.label);
  }
  return (facet, id) => names.get(`${facet}:${id}`) ?? String(id);
}
