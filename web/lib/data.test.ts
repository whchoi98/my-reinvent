import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NotFoundError, REQUEST_TIMEOUT_MS, load, settleAll, settleSome, useLoad, useLoadAll } from "./data";

const answer = (status: number, body: unknown = {}) => Promise.resolve(new Response(JSON.stringify(body), { status }));

afterEach(() => {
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
