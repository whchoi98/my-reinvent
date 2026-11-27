import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  NotFoundError, RECHECK_AFTER_MS, REQUEST_TIMEOUT_MS, keepFresh, load, recheck, refresh, settleAll, settleSome, useLoad, useLoadAll, watch,
} from "./data";

const answer = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers }));

// The loader keeps its state for the life of the module, so each test uses its own addresses and what a
// test watches is let go when it ends.
const undo: (() => void)[] = [];
function watching(url: string, listener: () => void = () => undefined): () => void {
  const stop = watch(url, listener);
  undo.push(stop);
  return stop;
}

afterEach(() => {
  for (const stop of undo.splice(0)) stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("load", () => {
  it("asks once per address", async () => {
    const fetch = vi.fn(() => answer(200, { n: 1 }));
    vi.stubGlobal("fetch", fetch);
    const [a, b] = await Promise.all([load("/data/a.json"), load("/data/a.json")]);
    expect(a).toEqual({ n: 1 });
    expect(b).toBe(a);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("treats 403 and 404 as missing", async () => {
    vi.stubGlobal("fetch", vi.fn(() => answer(403)));
    await expect(load("/data/b.json")).rejects.toBeInstanceOf(NotFoundError);
    vi.stubGlobal("fetch", vi.fn(() => answer(404)));
    await expect(load("/data/c.json")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("forgets a failed request so the next call asks again", async () => {
    const fetch = vi.fn().mockImplementationOnce(() => answer(500)).mockImplementationOnce(() => answer(200, { n: 2 }));
    vi.stubGlobal("fetch", fetch);
    await expect(load("/data/d.json")).rejects.not.toBeInstanceOf(NotFoundError);
    await expect(load("/data/d.json")).resolves.toEqual({ n: 2 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("gives up on a request that takes too long, as a failure the visitor can retry", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const hang = (_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      signals.push(init!.signal!);
      init!.signal!.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
    });
    const fetch = vi.fn(hang).mockImplementationOnce(hang).mockImplementationOnce(() => answer(200, { n: 3 }));
    vi.stubGlobal("fetch", fetch);
    const slow = load("/data/slow.json");
    const failed = expect(slow).rejects.not.toBeInstanceOf(NotFoundError);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
    expect(signals[0].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await failed;
    expect(signals[0].aborted).toBe(true);
    expect(REQUEST_TIMEOUT_MS).toBe(25_000);
    await expect(load("/data/slow.json")).resolves.toEqual({ n: 3 });
  });
});

function Status({ url }: { url: string | null }) {
  const { state } = useLoad<{ n: number }>(url);
  return createElement("p", null, state.status === "ready" ? `ready ${state.data.n}` : state.status);
}

describe("useLoad", () => {
  it("is ready on the first render when the address was loaded before", async () => {
    vi.stubGlobal("fetch", vi.fn(() => answer(200, { n: 4 })));
    expect(renderToStaticMarkup(createElement(Status, { url: "/data/e.json" }))).toBe("<p>loading</p>");
    await load("/data/e.json");
    expect(renderToStaticMarkup(createElement(Status, { url: "/data/e.json" }))).toBe("<p>ready 4</p>");
    expect(renderToStaticMarkup(createElement(Status, { url: null }))).toBe("<p>loading</p>");
  });

  it("does not keep a failed address as loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(() => answer(500)));
    await expect(load("/data/f.json")).rejects.toThrow();
    expect(renderToStaticMarkup(createElement(Status, { url: "/data/f.json" }))).toBe("<p>loading</p>");
  });
});

/** A network that answers each address with the next of its files, the last one from then on. */
function serve(files: Record<string, Promise<Response>[]>) {
  const fetch = vi.fn((url: string) => {
    const left = files[url];
    return (left.length > 1 ? left.shift()! : left[0]).then((response) => response.clone());
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("refresh", () => {
  it("puts a newer file in the place of the one the page holds and tells the screens that show it", async () => {
    const fetch = serve({ "/data/r1.json": [answer(200, { n: 1 }, { etag: '"a"' }), answer(200, { n: 2 }, { etag: '"b"' })] });
    await load("/data/r1.json");
    const told = vi.fn();
    watching("/data/r1.json", told);
    await refresh("/data/r1.json");
    expect(told).toHaveBeenCalledTimes(1);
    await expect(load("/data/r1.json")).resolves.toEqual({ n: 2 });
    expect(renderToStaticMarkup(createElement(Status, { url: "/data/r1.json" }))).toBe("<p>ready 2</p>");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("leaves the screens alone when the answer is the file they already have", async () => {
    serve({ "/data/r2.json": [answer(200, { n: 1 }, { etag: '"a"' })] });
    const first = await load("/data/r2.json");
    const told = vi.fn();
    watching("/data/r2.json", told);
    await refresh("/data/r2.json");
    expect(told).not.toHaveBeenCalled();
    expect(await load("/data/r2.json")).toBe(first);
  });

  it("tells files apart by the time of their last change when there is no etag", async () => {
    serve({ "/data/r3.json": [
      answer(200, { n: 1 }, { "last-modified": "Thu, 19 Nov 2026 07:04:18 GMT" }),
      answer(200, { n: 1 }, { "last-modified": "Thu, 19 Nov 2026 07:04:18 GMT" }),
      answer(200, { n: 2 }, { "last-modified": "Fri, 27 Nov 2026 00:07:05 GMT" }),
    ] });
    await load("/data/r3.json");
    const told = vi.fn();
    watching("/data/r3.json", told);
    await refresh("/data/r3.json");
    expect(told).not.toHaveBeenCalled();
    await refresh("/data/r3.json");
    expect(told).toHaveBeenCalledTimes(1);
    await expect(load("/data/r3.json")).resolves.toEqual({ n: 2 });
  });

  it("takes the answer when nothing tells the files apart", async () => {
    serve({ "/data/r4.json": [answer(200, { n: 1 }), answer(200, { n: 2 })] });
    await load("/data/r4.json");
    await refresh("/data/r4.json");
    await expect(load("/data/r4.json")).resolves.toEqual({ n: 2 });
  });

  it("keeps what the page has when the request fails or the file is gone", async () => {
    serve({ "/data/r5.json": [answer(200, { n: 1 }, { etag: '"a"' }), answer(500), answer(403)] });
    await load("/data/r5.json");
    const told = vi.fn();
    watching("/data/r5.json", told);
    await refresh("/data/r5.json");
    await refresh("/data/r5.json");
    expect(told).not.toHaveBeenCalled();
    await expect(load("/data/r5.json")).resolves.toEqual({ n: 1 });
    expect(renderToStaticMarkup(createElement(Status, { url: "/data/r5.json" }))).toBe("<p>ready 1</p>");
  });

  it("asks nothing for an address the page never loaded", async () => {
    const fetch = serve({ "/data/r6.json": [answer(200, { n: 1 })] });
    await refresh("/data/r6.json");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("waits for a load that is still on its way and then reads again, so a notice that comes early is not lost", async () => {
    let arrive: (response: Response) => void = () => {};
    const fetch = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { arrive = resolve; }))
      .mockImplementationOnce(() => answer(200, { n: 2 }, { etag: '"b"' }));
    vi.stubGlobal("fetch", fetch);
    const loading = load("/data/r8.json"); // the page is still reading the stored copy, a large file
    const told = vi.fn();
    watching("/data/r8.json", told);
    const refreshing = refresh("/data/r8.json"); // the worker already has the new file and names it
    arrive(await answer(200, { n: 1 }, { etag: '"a"' }));
    await expect(loading).resolves.toEqual({ n: 1 });
    await refreshing;
    expect(told).toHaveBeenCalledTimes(1);
    await expect(load("/data/r8.json")).resolves.toEqual({ n: 2 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("asks nothing when the load it waited for fails: the screen offers its own retry", async () => {
    let fail: (response: Response) => void = () => {};
    const fetch = vi.fn().mockImplementationOnce(() => new Promise<Response>((resolve) => { fail = resolve; }));
    vi.stubGlobal("fetch", fetch);
    const loading = load("/data/r9.json");
    const refreshing = refresh("/data/r9.json");
    fail(await answer(500));
    await expect(loading).rejects.toThrow();
    await refreshing;
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("no longer tells a screen that stopped watching", async () => {
    serve({ "/data/r7.json": [answer(200, { n: 1 }, { etag: '"a"' }), answer(200, { n: 2 }, { etag: '"b"' })] });
    await load("/data/r7.json");
    const gone = vi.fn(), there = vi.fn();
    const stop = watching("/data/r7.json", gone);
    watching("/data/r7.json", there);
    stop();
    await refresh("/data/r7.json");
    expect(gone).not.toHaveBeenCalled();
    expect(there).toHaveBeenCalledTimes(1);
  });
});

describe("recheck", () => {
  it("reads again what a screen shows and forgets the rest, so its next use asks", async () => {
    const fetch = serve({
      "/data/c1.json": [answer(200, { n: 1 }, { etag: '"a"' }), answer(200, { n: 2 }, { etag: '"b"' })],
      "/data/c2.json": [answer(200, { n: 5 }, { etag: '"x"' }), answer(200, { n: 6 }, { etag: '"y"' })],
    });
    await Promise.all([load("/data/c1.json"), load("/data/c2.json")]);
    const told = vi.fn();
    watching("/data/c1.json", told);
    await recheck();
    expect(told).toHaveBeenCalledTimes(1);
    expect(renderToStaticMarkup(createElement(Status, { url: "/data/c1.json" }))).toBe("<p>ready 2</p>");
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/data/c1.json", "/data/c2.json", "/data/c1.json"]);
    expect(renderToStaticMarkup(createElement(Status, { url: "/data/c2.json" }))).toBe("<p>loading</p>");
    await expect(load("/data/c2.json")).resolves.toEqual({ n: 6 });
  });
});

/** The parts of the browser keepFresh listens to. */
function browser(options: { controlled?: boolean } = {}) {
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const worker = Object.assign(new EventTarget(), { controller: options.controlled ? {} : null });
  vi.stubGlobal("document", page);
  vi.stubGlobal("navigator", { serviceWorker: worker });
  const show = (state: "visible" | "hidden") => {
    page.visibilityState = state;
    page.dispatchEvent(new Event("visibilitychange"));
  };
  return { worker, show };
}

describe("keepFresh", () => {
  it("reads a file again when the service worker names it as changed", async () => {
    serve({ "/data/k1.json": [answer(200, { n: 1 }, { etag: '"a"' }), answer(200, { n: 2 }, { etag: '"b"' })] });
    const { worker } = browser();
    await load("/data/k1.json");
    const told = vi.fn();
    watching("/data/k1.json", told);
    const stop = keepFresh();
    worker.dispatchEvent(new MessageEvent("message", { data: { type: "data", path: "/data/k1.json" } }));
    await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(1));
    await expect(load("/data/k1.json")).resolves.toEqual({ n: 2 });
    stop();
  });

  it("ignores other messages and, once undone, the worker altogether", async () => {
    const fetch = serve({ "/data/k2.json": [answer(200, { n: 1 }, { etag: '"a"' }), answer(200, { n: 2 }, { etag: '"b"' })] });
    const { worker } = browser();
    await load("/data/k2.json");
    const stop = keepFresh();
    for (const data of [null, "data", { type: "warm", urls: ["/data/k2.json"] }, { type: "data" }, { type: "data", path: 7 }]) {
      worker.dispatchEvent(new MessageEvent("message", { data }));
    }
    stop();
    worker.dispatchEvent(new MessageEvent("message", { data: { type: "data", path: "/data/k2.json" } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reads the shown files again when the page comes back to the front after a long time, not after a short one", async () => {
    vi.useFakeTimers();
    const fetch = serve({ "/data/k3.json": [answer(200, { n: 1 }, { etag: '"a"' }), answer(200, { n: 2 }, { etag: '"b"' })] });
    const { show } = browser();
    await load("/data/k3.json");
    const told = vi.fn();
    watching("/data/k3.json", told);
    const stop = keepFresh();
    show("hidden");
    await vi.advanceTimersByTimeAsync(RECHECK_AFTER_MS - 1);
    show("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    show("hidden");
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(1); // going to the back asks nothing
    show("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(told).toHaveBeenCalledTimes(1);
    await expect(load("/data/k3.json")).resolves.toEqual({ n: 2 });
    show("hidden");
    show("visible");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2); // the wait starts again after a check
    stop();
  });

  it("reads the shown files again when a new service worker replaces the one that answered the page", async () => {
    serve({ "/data/k4.json": [answer(200, { n: 1 }, { etag: '"a"' }), answer(200, { n: 2 }, { etag: '"b"' })] });
    const { worker } = browser({ controlled: true });
    await load("/data/k4.json");
    const told = vi.fn();
    watching("/data/k4.json", told);
    const stop = keepFresh();
    worker.dispatchEvent(new Event("controllerchange"));
    await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(1));
    stop();
  });

  it("asks nothing when the first service worker of a page takes it over: that page read the network itself", async () => {
    const fetch = serve({ "/data/k5.json": [answer(200, { n: 1 }, { etag: '"a"' })] });
    const { worker } = browser({ controlled: false });
    await load("/data/k5.json");
    watching("/data/k5.json", () => undefined);
    const stop = keepFresh();
    worker.dispatchEvent(new Event("controllerchange"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetch).toHaveBeenCalledTimes(1);
    stop();
  });

  it("works where the browser gives no service worker", async () => {
    vi.useFakeTimers();
    const fetch = serve({ "/data/k6.json": [answer(200, { n: 1 }, { etag: '"a"' }), answer(200, { n: 2 }, { etag: '"b"' })] });
    const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
    vi.stubGlobal("document", page);
    vi.stubGlobal("navigator", {});
    await load("/data/k6.json");
    watching("/data/k6.json", () => undefined);
    const stop = keepFresh();
    await vi.advanceTimersByTimeAsync(RECHECK_AFTER_MS);
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);
    stop();
  });
});

function StatusAll({ urls }: { urls: string[] }) {
  const { state } = useLoadAll<{ n: number }>(urls);
  return createElement("p", null, state.status === "ready" ? `ready ${state.data.map((item) => item.n).join(",")}` : state.status);
}

describe("useLoadAll", () => {
  it("is ready in the order of the addresses once all of them were loaded before", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string) => answer(200, { n: url.endsWith("g1.json") ? 1 : 2 })));
    const urls = ["/data/g2.json", "/data/g1.json"];
    expect(renderToStaticMarkup(createElement(StatusAll, { urls }))).toBe("<p>loading</p>");
    await load("/data/g1.json");
    expect(renderToStaticMarkup(createElement(StatusAll, { urls }))).toBe("<p>loading</p>");
    await load("/data/g2.json");
    expect(renderToStaticMarkup(createElement(StatusAll, { urls }))).toBe("<p>ready 2,1</p>");
    // Another list does not show this list's data.
    expect(renderToStaticMarkup(createElement(StatusAll, { urls: ["/data/g1.json", "/data/g3.json"] }))).toBe("<p>loading</p>");
  });

  it("is ready with no data for an empty list, and fetches nothing", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(renderToStaticMarkup(createElement(StatusAll, { urls: [] }))).toBe("<p>ready </p>");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("settles to ready, missing or failed", () => {
    const ok = (n: number): PromiseSettledResult<number> => ({ status: "fulfilled", value: n });
    const no = (reason: unknown): PromiseSettledResult<number> => ({ status: "rejected", reason });
    expect(settleAll([ok(1), ok(2)])).toEqual({ status: "ready", data: [1, 2] });
    expect(settleAll([])).toEqual({ status: "ready", data: [] });
    expect(settleAll([ok(1), no(new NotFoundError("x"))])).toEqual({ status: "missing" });
    expect(settleAll([no(new Error("500")), ok(1)])).toEqual({ status: "failed" });
    expect(settleAll([no(new Error("500")), no(new NotFoundError("x"))])).toEqual({ status: "missing" });
  });
});

describe("settleSome", () => {
  it("keeps the order and turns a missing or failed address into null", () => {
    const ok = (n: number): PromiseSettledResult<number> => ({ status: "fulfilled", value: n });
    const no = (reason: unknown): PromiseSettledResult<number> => ({ status: "rejected", reason });
    expect(settleSome([ok(1), no(new NotFoundError("x")), ok(3), no(new Error("500"))])).toEqual({ status: "ready", data: [1, null, 3, null] });
    expect(settleSome([])).toEqual({ status: "ready", data: [] });
  });
});
