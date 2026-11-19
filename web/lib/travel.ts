import { travelBetween } from "./venues";

/** Minutes between venues, door to door. These are estimates; the screen says so. The table lives in venues.ts. */
export function travelMinutes(from: string | null, to: string | null): number {
  return travelBetween(from, to)?.minutes ?? 0;
}
