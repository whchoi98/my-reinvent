import { readFileSync } from "node:fs";
import vm from "node:vm";

import { describe, expect, it } from "vitest";

import manifest from "@/app/manifest";

import { warmMonthUrls, warmUrls } from "./pwa";

const ORIGIN = "https://site.test";

/**
 * The worker's own `warmable`, run from the file the browser loads, so the rule and the list cannot drift
 * apart. The worker only registers listeners when it starts; nothing else of it runs here.
 */
function workerRule(): (path: unknown) => string | null {
  const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  const context = vm.createContext({ URL, self: { location: { origin: ORIGIN }, addEventListener: () => {} } });
  vm.runInContext(source, context);
  return context.warmable;
}

describe("warmMonthUrls", () => {
  const months = (...ids: unknown[]) => ids.map((id) => ({ id, count: 1 }));

  it("names the month files of the three newest months, which the default list reads", () => {
    expect(warmMonthUrls({ year: 2026, months: months("2026-12", "2026-11", "2026-10", "2026-09") })).toEqual([
      "/data/whatsnew/2026/months/2026-12.json",
      "/data/whatsnew/2026/months/2026-11.json",
      "/data/whatsnew/2026/months/2026-10.json",
    ]);
  });

  it("names fewer when the index has fewer months", () => {
    expect(warmMonthUrls({ year: 2025, months: months("2025-12") })).toEqual(["/data/whatsnew/2025/months/2025-12.json"]);
    expect(warmMonthUrls({ year: 2025, months: [] })).toEqual([]);
  });

  it("names none for an index without a months array or without a known year", () => {
    for (const index of [null, "x", [], {}, { year: 2026 }, { year: 2026, months: "2026-11" }, { year: 2027, months: months("2027-01") },
      { year: "2026", months: months("2026-11") }]) {
      expect(warmMonthUrls(index)).toEqual([]);
    }
  });

  it("leaves out an id that is not YYYY-MM", () => {
    expect(warmMonthUrls({ year: 2026, months: [...months("2026-11", "../../x", 202610), null] })).toEqual([
      "/data/whatsnew/2026/months/2026-11.json",
    ]);
    expect(warmMonthUrls({ year: 2026, months: months("2026-13", "2026-1", "2026-11?x", "2026-10") })).toEqual([]);
  });
});

describe("warmUrls", () => {
  it("lists the main screens and the list data of the language", () => {
    const urls = warmUrls("ko");
    expect(urls).toContain("/ko");
    expect(urls).toContain("/ko/2026/sessions");
    expect(urls).toContain("/data/2026/index.ko.json");
    expect(urls).toContain("/data/whatsnew/2025/index.json");
  });

  it("uses the language of the page for the data files", () => {
    const urls = warmUrls("en");
    expect(urls).toContain("/data/2025/labels.en.json");
    expect(urls.some((url) => url.includes(".ko."))).toBe(false);
  });

  it("warms the venue map, which exists for 2026 only, and the worker keeps it", () => {
    const warmable = workerRule();
    for (const lang of ["ko", "en"] as const) {
      expect(warmUrls(lang)).toContain(`/${lang}/2026/map`);
      expect(warmUrls(lang)).not.toContain(`/${lang}/2025/map`);
      expect(warmable(`/${lang}/2026/map`)).toBe(`/${lang}/2026/map`);
      // A stored copy is looked up by its full address when the cache is trimmed: a warmed page is not trimmed first.
      expect(warmable(`${ORIGIN}/${lang}/2026/map`)).toBe(`/${lang}/2026/map`);
    }
  });

  it("stays within the 40 addresses the worker takes from one message", () => {
    for (const lang of ["ko", "en"] as const) expect(warmUrls(lang).length).toBeLessThanOrEqual(40);
  });

  it("holds same-origin paths only, without duplicates", () => {
    const urls = warmUrls("ko");
    for (const url of urls) {
      expect(url.startsWith("/")).toBe(true);
      expect(url.startsWith("//")).toBe(false);
    }
    expect(new Set(urls).size).toBe(urls.length);
  });
});

describe("the worker's rule for addresses stored ahead of time", () => {
  const warmable = workerRule();

  it("accepts every page that warmUrls names, in both languages", () => {
    for (const lang of ["ko", "en"] as const) {
      const pages = warmUrls(lang).filter((url) => !url.startsWith("/data/"));
      expect(pages.length).toBeGreaterThan(0);
      for (const url of pages) expect(warmable(url), url).toBe(url);
    }
  });

  it("accepts every data file that warmUrls and warmMonthUrls name, in both languages", () => {
    const months = warmMonthUrls({ year: 2026, months: [{ id: "2026-12" }, { id: "2026-11" }, { id: "2026-10" }] });
    for (const lang of ["ko", "en"] as const) {
      const data = [...warmUrls(lang).filter((url) => url.startsWith("/data/")), ...months];
      expect(data.length).toBeGreaterThan(months.length);
      for (const url of data) expect(warmable(url), url).toBe(url);
    }
  });

  it("still refuses other pages, other origins, queries and paths that climb out", () => {
    for (const url of ["/ko/2026/other", "/ja/2026/map", "/ko/2026/map?day=2026-12-01", "https://elsewhere.test/ko", "/data/../x.json", 7]) {
      expect(warmable(url), String(url)).toBeNull();
    }
  });
});

type Visit = { answer: Response; settle: () => Promise<void> };

/**
 * The worker file run against stand-ins for what the browser gives it: the cache storage, the network and the
 * open windows. `network` answers every request the worker sends; `posted` collects what the windows are told.
 */
function workerWith(network: () => Response | Promise<Response>, options: { full?: () => boolean } = {}) {
  const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  const stores = new Map<string, Map<string, Response>>();
  const posted: unknown[] = [];
  const address = (key: string | Request) => new URL(typeof key === "string" ? key : key.url, ORIGIN).href;
  const caches = {
    open: async (name: string) => {
      const entries = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, entries);
      return {
        match: async (key: string | Request) => entries.get(address(key))?.clone(),
        put: async (key: string | Request, response: Response) => {
          if (options.full?.()) throw new DOMException("no room", "QuotaExceededError");
          entries.set(address(key), response);
        },
        keys: async () => [...entries.keys()].map((url) => ({ url })),
        delete: async (key: string | Request) => entries.delete(address(key)),
      };
    },
  };
  const context = vm.createContext({
    URL,
    caches,
    // The worker only stores an answer of type "basic", which a same-origin answer has in the browser.
    fetch: async () => Object.defineProperty(await network(), "type", { value: "basic" }),
    self: {
      location: { origin: ORIGIN },
      addEventListener: () => {},
      clients: { matchAll: async () => [{ postMessage: (message: unknown) => posted.push(message) }] },
    },
  });
  vm.runInContext(source, context);
  /** One request of a page for a data file: the worker's answer, and `settle` for what it does behind the scenes. */
  const visit = async (path: string): Promise<Visit> => {
    const waits: Promise<unknown>[] = [];
    const event = { request: new Request(ORIGIN + path), waitUntil: (work: Promise<unknown>) => { waits.push(work); } };
    const answer: Response = await context.data(event);
    return { answer, settle: async () => { for (let done = 0; done < waits.length; done += 1) await waits[done]; } };
  };
  /** The worker's own warm-up: it fetches the addresses and stores them ahead of time. */
  const warm = (paths: string[]): Promise<void> => context.warm(paths);
  return { visit, warm, posted };
}

const file = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { headers });

describe("the worker's answer for a data file", () => {
  const PATH = "/data/whatsnew/2026/index.json";

  it("answers from the stored copy and tells the open windows when the network then gave another file", async () => {
    let served = file({ total: 501 }, { etag: '"a"' });
    const { visit, posted } = workerWith(() => served);
    const first = await visit(PATH);
    expect(await first.answer.json()).toEqual({ total: 501 });
    await first.settle();
    expect(posted).toEqual([]); // nothing was stored before, so the page already has the newest file

    served = file({ total: 733 }, { etag: '"b"' });
    const second = await visit(PATH);
    expect(await second.answer.json()).toEqual({ total: 501 });
    await second.settle();
    expect(posted).toEqual([{ type: "data", path: PATH }]);

    served = file({ total: 733 }, { etag: '"b"' });
    const third = await visit(PATH);
    expect(await third.answer.json()).toEqual({ total: 733 });
    await third.settle();
    expect(posted).toHaveLength(1); // the same file again: nothing more to tell
  });

  it("compares by the time of the last change when the answers carry no etag", async () => {
    let served = file({ n: 1 }, { "last-modified": "Thu, 19 Nov 2026 07:04:18 GMT" });
    const { visit, posted } = workerWith(() => served);
    await (await visit(PATH)).settle();
    served = file({ n: 1 }, { "last-modified": "Thu, 19 Nov 2026 07:04:18 GMT" });
    await (await visit(PATH)).settle();
    expect(posted).toEqual([]);
    served = file({ n: 2 }, { "last-modified": "Fri, 27 Nov 2026 00:07:05 GMT" });
    await (await visit(PATH)).settle();
    expect(posted).toEqual([{ type: "data", path: PATH }]);
  });

  it("compares the files themselves when the answers carry neither", async () => {
    let served = file({ n: 1 });
    const { visit, posted } = workerWith(() => served);
    await (await visit(PATH)).settle();
    served = file({ n: 1 });
    await (await visit(PATH)).settle();
    expect(posted).toEqual([]);
    served = file({ n: 2 });
    const changed = await visit(PATH);
    await changed.settle();
    expect(posted).toEqual([{ type: "data", path: PATH }]);
    expect(await changed.answer.json()).toEqual({ n: 1 }); // comparing did not use up the answer given to the page
  });

  it("still tells the page when a warm-up stored the new file before the page's own request came back", async () => {
    const answers: (Response | Promise<Response>)[] = [file({ n: 1 }, { etag: '"a"' })];
    const { visit, warm, posted } = workerWith(() => answers.shift()!);
    await (await visit(PATH)).settle();

    let arrive: (response: Response) => void = () => {};
    answers.push(new Promise<Response>((resolve) => { arrive = resolve; }), file({ n: 2 }, { etag: '"b"' }));
    const slow = await visit(PATH); // the page holds the old copy; its request is still on the way
    expect(await slow.answer.json()).toEqual({ n: 1 });
    await warm([PATH]); // takes the second answer and stores it
    arrive(file({ n: 2 }, { etag: '"b"' }));
    await slow.settle();
    expect(posted).toEqual([{ type: "data", path: PATH }]);
  });

  it("tells nothing when the new file could not be stored, so a page does not read the old copy again and again", async () => {
    let served = file({ n: 1 }, { etag: '"a"' });
    let full = false;
    const { visit, posted } = workerWith(() => served, { full: () => full });
    await (await visit(PATH)).settle();
    full = true;
    served = file({ n: 2 }, { etag: '"b"' });
    const second = await visit(PATH);
    expect(await second.answer.json()).toEqual({ n: 1 });
    await second.settle();
    expect(posted).toEqual([]);
  });

  it("keeps the stored copy and tells nothing when the network answers with an error", async () => {
    let served = file({ n: 1 }, { etag: '"a"' });
    const { visit, posted } = workerWith(() => served);
    await (await visit(PATH)).settle();
    served = new Response("no", { status: 503 });
    await (await visit(PATH)).settle();
    expect(posted).toEqual([]);
    served = new Response("no", { status: 503 });
    expect(await (await visit(PATH)).answer.json()).toEqual({ n: 1 });
  });
});

describe("manifest", () => {
  const m = manifest();

  it("starts on the Korean home as a standalone app", () => {
    expect(m.start_url).toBe("/ko");
    expect(m.display).toBe("standalone");
  });

  it("has three icons and exactly one maskable", () => {
    expect(m.icons).toHaveLength(3);
    expect(m.icons?.filter((icon) => icon.purpose === "maskable")).toHaveLength(1);
  });
});
