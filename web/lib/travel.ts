/** Minutes between venues, door to door. These are estimates; the screen says so. */
const PAIRS: [string, string, number][] = [
  ["venetian", "caesars-forum", 15],
  ["venetian", "wynn-encore", 15],
  ["venetian", "caesars-palace", 20],
  ["caesars-forum", "caesars-palace", 15],
  ["caesars-forum", "wynn-encore", 25],
  ["caesars-palace", "wynn-encore", 30],
  ["mgm-grand", "caesars-palace", 30],
  ["mgm-grand", "caesars-forum", 30],
  ["mgm-grand", "venetian", 35],
  ["mgm-grand", "wynn-encore", 40],
  ["allegiant-stadium", "mgm-grand", 30],
];
const UNKNOWN_PAIR = 45;
const NOWHERE = new Set(["various-locations"]);
const TABLE = new Map(PAIRS.flatMap(([a, b, minutes]) => [[`${a}|${b}`, minutes], [`${b}|${a}`, minutes]] as [string, number][]));

export function travelMinutes(from: string | null, to: string | null): number {
  if (!from || !to || from === to || NOWHERE.has(from) || NOWHERE.has(to)) return 0;
  return TABLE.get(`${from}|${to}`) ?? UNKNOWN_PAIR;
}
