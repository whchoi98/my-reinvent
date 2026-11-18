import { afterEach, describe, expect, it, vi } from "vitest";

import { NotFoundError, load } from "./data";

const answer = (status: number, body: unknown = {}) => Promise.resolve(new Response(JSON.stringify(body), { status }));

afterEach(() => vi.unstubAllGlobals());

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
});
