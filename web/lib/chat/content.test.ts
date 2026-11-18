import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { cachedContent, folderReader, s3Reader, type ReadFile } from "./content";

const index = JSON.stringify({ year: 2026, lang: "ko", generatedAt: "x", facets: {}, sessions: [] });
const news = JSON.stringify({ year: 2026, range: { from: "a", to: "b" }, categories: [], items: [] });
const detail = (key: string) => JSON.stringify({ key, year: 2026, title: { ko: "a", en: "a" } });

function fakeRead(files: Record<string, string>) {
  return vi.fn<ReadFile>(async (path) => files[path] ?? null);
}

describe("cachedContent", () => {
  it("reads a list once inside five minutes and again after", async () => {
    let now = 1_000;
    const read = fakeRead({ "data/2026/index.ko.json": index, "data/whatsnew/2026.json": news });
    const content = cachedContent(read, () => now);
    await content.index(2026, "ko");
    now += 4 * 60 * 1000;
    await content.index(2026, "ko");
    expect(read).toHaveBeenCalledTimes(1);
    now += 2 * 60 * 1000;
    await content.index(2026, "ko");
    expect(read).toHaveBeenCalledTimes(2);
    await content.whatsNew(2026);
    expect(read).toHaveBeenLastCalledWith("data/whatsnew/2026.json");
  });

  it("keeps the languages apart and does not keep a failed read", async () => {
    const read = vi.fn<ReadFile>().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(index);
    const content = cachedContent(read);
    await expect(content.index(2026, "ko")).rejects.toThrow("boom");
    await content.index(2026, "ko");
    await content.index(2026, "en");
    expect(read.mock.calls.map((call) => call[0])).toEqual(["data/2026/index.ko.json", "data/2026/index.ko.json", "data/2026/index.en.json"]);
  });

  it("gives null for a missing session or a bad key and reads a session once", async () => {
    const read = fakeRead({ "data/2026/sessions/2026-ANT319.json": detail("2026-ANT319") });
    const content = cachedContent(read);
    expect(await content.session(2026, "2026-NOPE1")).toBeNull();
    expect(await content.session(2026, "../../etc/passwd")).toBeNull();
    expect((await content.session(2026, "2026-ANT319"))?.key).toBe("2026-ANT319");
    await content.session(2026, "2026-ANT319");
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("shares one read between concurrent calls and remembers a miss", async () => {
    let release: (text: string) => void = () => undefined;
    const read = vi.fn<ReadFile>((path) => (path.includes("2026-SLOW1") ? new Promise((resolve) => { release = resolve; }) : Promise.resolve(null)));
    const content = cachedContent(read);
    const first = content.session(2026, "2026-SLOW1");
    const second = content.session(2026, "2026-SLOW1");
    release(detail("2026-SLOW1"));
    expect((await first)?.key).toBe("2026-SLOW1");
    expect(await second).toBe(await first);
    expect(read).toHaveBeenCalledTimes(1);
    expect(await content.session(2026, "2026-GONE1")).toBeNull();
    expect(await content.session(2026, "2026-GONE1")).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("asks again for a miss after five minutes and forgets a failed read", async () => {
    let now = 0;
    const read = vi.fn<ReadFile>().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("boom")).mockResolvedValue(detail("2026-LATE1"));
    const content = cachedContent(read, () => now);
    expect(await content.session(2026, "2026-LATE1")).toBeNull();
    now += 5 * 60 * 1000 + 1;
    await expect(content.session(2026, "2026-LATE1")).rejects.toThrow("boom");
    expect((await content.session(2026, "2026-LATE1"))?.key).toBe("2026-LATE1");
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("keeps at most 200 sessions", async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 201; i++) files[`data/2026/sessions/2026-S${i}.json`] = detail(`2026-S${i}`);
    const read = fakeRead(files);
    const content = cachedContent(read);
    for (let i = 0; i < 201; i++) await content.session(2026, `2026-S${i}`);
    await content.session(2026, "2026-S0"); // the oldest was dropped
    expect(read).toHaveBeenCalledTimes(202);
    await content.session(2026, "2026-S200"); // the newest is still held
    expect(read).toHaveBeenCalledTimes(202);
  });
});

describe("a session file S3 refuses to show", () => {
  it("counts as missing, while a list that is refused still fails", async () => {
    const denied = Object.assign(new Error("Access Denied"), { name: "AccessDenied", $metadata: { httpStatusCode: 403 } });
    const content = cachedContent(async () => { throw denied; });
    expect(await content.session(2025, "2025-ZZZ999")).toBeNull();
    await expect(content.index(2025, "ko")).rejects.toThrow("Access Denied");
  });
});

describe("s3Reader", () => {
  it("reads under public/ and turns NoSuchKey into null", async () => {
    const send = vi.fn(async (command: { input: { Bucket: string; Key: string } }) => {
      if (command.input.Key.endsWith("missing.json")) throw Object.assign(new Error("gone"), { name: "NoSuchKey" });
      return { Body: { transformToString: async () => "hello" } };
    });
    const read = s3Reader({ send } as never, "bucket-x");
    expect(await read("data/a.json")).toBe("hello");
    expect(send.mock.calls[0][0].input).toEqual({ Bucket: "bucket-x", Key: "public/data/a.json" });
    expect(await read("data/missing.json")).toBeNull();
  });

  it("lets other failures through", async () => {
    const read = s3Reader({ send: async () => { throw new Error("denied"); } } as never, "b");
    await expect(read("data/a.json")).rejects.toThrow("denied");
  });
});

describe("folderReader", () => {
  it("reads a file and gives null for a missing one or a parent path", async () => {
    const root = await mkdtemp(join(tmpdir(), "chat-content-"));
    await mkdir(join(root, "data"));
    await writeFile(join(root, "data", "a.json"), "{}");
    const read = folderReader(root);
    expect(await read("data/a.json")).toBe("{}");
    expect(await read("data/none.json")).toBeNull();
    expect(await read("../x.json")).toBeNull();
  });
});
