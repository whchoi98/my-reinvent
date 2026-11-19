import { describe, expect, it, vi } from "vitest";

import type { ContentSource } from "./content";
import { TOOLS, mcpKnowledge, runTool } from "./tools";
import type { IndexSession, NewsItem } from "@/lib/types";

const slot = (date: string, start: string) => ({ date, start, end: "12:00", venue: "venetian", room: "Room 1" });
const session = (key: string, over: Partial<IndexSession> = {}): IndexSession => ({
  key, code: key.slice(5), title: `Title ${key}`, oneLine: `About ${key}`, type: "breakout-session", level: 300,
  topics: ["generative-ai"], services: ["amazon-bedrock"], roles: [], industries: [], interests: [],
  times: [slot("2026-12-02", "10:00")], speakers: ["Ann"], video: null, hasDetail: true, newLaunch: false, ...over,
});
const sessions = [
  session("2026-AIM300", { oneLine: "Agents with Bedrock" }),
  session("2026-ANT319", { topics: ["analytics"], level: 200, times: [slot("2026-12-01", "09:00")] }),
  session("2026-ACT001", { type: "chalk-talk", level: null, times: [] }),
  ...Array.from({ length: 12 }, (_, i) => session(`2026-BULK${i}`, { oneLine: "bulk entry" })),
];
const item = (id: string, date: string, over: Partial<NewsItem> = {}): NewsItem => ({
  id, date, url: `https://example.com/${id}`, title: { ko: `한글 ${id}`, en: `English ${id}` },
  summary: { ko: `요약 ${id}`, en: `Summary ${id}` }, categories: ["compute"], products: ["amazon-ec2"], sessions: [], ...over,
});

const detail = {
  key: "2026-AIM300", year: 2026, code: "AIM300", title: { ko: "제목", en: "Title" }, oneLine: { ko: "한 줄", en: "One line" },
  abstract: { ko: "초록", en: "Abstract" }, type: "breakout-session", level: 300,
  tags: { topics: [], services: [], roles: [], industries: [], interests: [] },
  speakers: [{ name: "Ann", company: "AWS", title: null }, { name: "Bo", company: null, title: null }],
  times: [slot("2026-12-02", "10:00")], video: null,
  summary: { ko: { text: "요약글", points: ["하나"] }, en: null }, detail: { ko: "길게".repeat(3000), en: null },
  chapters: [{ startSec: 30, title: { ko: "장", en: "Chapter" } }], whatsNew: [], related: [], download: null,
  source: { abstract: "x", transcript: false }, generated: null,
};

function fakeContent(): ContentSource {
  return {
    index: async (year, lang) => ({
      year, lang, generatedAt: "x", sessions,
      facets: {
        topic: [{ id: "generative-ai", label: "GenAI" }, { id: "analytics", label: "Analytics" }], service: [], role: [], industry: [], interest: [],
        type: [{ id: "breakout-session", label: "Breakout" }, { id: "chalk-talk", label: "Chalk" }], venue: [], level: [], day: year === 2026 ? [{ id: "2026-12-01", label: "1" }, { id: "2026-12-02", label: "2" }] : [],
      },
    }),
    whatsNew: async (year) => ({
      year, range: { from: "2026-01-01", to: "2026-12-01" },
      categories: [{ id: "compute", label: { ko: "컴퓨팅", en: "Compute" }, count: 2 }, { id: "ai", label: { ko: "AI", en: "AI" }, count: 1 }],
      items: [item("a", "2026-11-01"), item("b", "2026-11-20", { categories: ["ai"], products: ["amazon-bedrock"] }), item("c", "2026-11-10")],
    }),
    session: async (_year, key) => (key === "2026-AIM300" ? (detail as never) : null),
  };
}

const knowledge = vi.fn(async (query: string) => `docs for ${query}`);
const ctx = (lang: "ko" | "en" = "en") => ({ content: fakeContent(), knowledge, lang });
const run = async (name: string, input: unknown, lang: "ko" | "en" = "en") => JSON.parse(await runTool(name, input, ctx(lang)));

describe("TOOLS", () => {
  it("defines the four tools with descriptions and schemas", () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual(["search_sessions", "get_session", "search_whats_new", "aws_knowledge"]);
    for (const tool of TOOLS) {
      expect(tool.description.length).toBeGreaterThan(80);
      expect(tool.input_schema).toMatchObject({ type: "object" });
    }
  });
});

describe("search_sessions", () => {
  it("defaults to 2026, six sessions, in time order, with links in the chosen language", async () => {
    const out = await run("search_sessions", {}, "ko");
    expect(out.total).toBe(sessions.length);
    expect(out.sessions).toHaveLength(6);
    expect(out.sessions[0]).toMatchObject({
      key: "2026-ANT319", code: "ANT319", level: 200, hasDetail: true, link: "/ko/2026/sessions/2026-ANT319",
      when: { date: "2026-12-01", start: "09:00", venue: "venetian" },
    });
    expect(Object.keys(out.sessions[0]).sort()).toEqual(["code", "hasDetail", "key", "level", "link", "oneLine", "title", "topics", "type", "when"]);
  });

  it("filters by words, topic, level, type and day", async () => {
    expect((await run("search_sessions", { query: "agents bedrock" })).sessions.map((s: { key: string }) => s.key)).toEqual(["2026-AIM300"]);
    expect((await run("search_sessions", { topic: "analytics" })).total).toBe(1);
    expect((await run("search_sessions", { level: 200 })).total).toBe(1);
    const chalk = await run("search_sessions", { type: "chalk-talk" });
    expect(chalk.sessions[0].when).toBeNull();
    const day = await run("search_sessions", { day: "2026-12-02" });
    expect(day.total).toBe(sessions.length - 2);
  });

  it("caps limit at 10 and keeps at least 1", async () => {
    expect((await run("search_sessions", { limit: 50 })).sessions).toHaveLength(10);
    expect((await run("search_sessions", { limit: 0 })).sessions).toHaveLength(1);
    expect((await run("search_sessions", { limit: 2 })).sessions).toHaveLength(2);
  });

  it("answers bad input with an error the model can act on", async () => {
    expect((await run("search_sessions", { year: 2024 })).error).toMatch(/year/);
    expect((await run("search_sessions", { level: 250 })).error).toMatch(/level/);
    expect((await run("search_sessions", { query: 5 })).error).toMatch(/query/);
    expect((await run("search_sessions", { limit: "many" })).error).toMatch(/limit/);
    expect((await run("search_sessions", { day: "tomorrow" })).error).toMatch(/2026-12-01, 2026-12-02/);
    expect((await run("search_sessions", { year: 2025, day: "2025-12-02" })).error).toMatch(/no schedule/);
    expect((await run("search_sessions", { topic: "nope" })).error).toMatch(/generative-ai, analytics/);
    expect((await run("search_sessions", { type: "nope" })).error).toMatch(/chalk-talk/);
  });
});

describe("get_session", () => {
  it("returns the detail in the chosen language, with the detail cut at 5,000 characters", async () => {
    const out = await run("get_session", { key: "2026-AIM300" }, "ko");
    expect(out).toMatchObject({
      key: "2026-AIM300", title: "제목", oneLine: "한 줄", summary: "요약글", points: ["하나"],
      speakers: ["Ann (AWS)", "Bo"], chapters: [{ at: 30, title: "장" }], link: "/ko/2026/sessions/2026-AIM300",
    });
    expect(out.detail).toHaveLength(5000);
  });

  it("falls back to the abstract when the language has no write-up", async () => {
    const out = await run("get_session", { key: "2026-AIM300" }, "en");
    expect(out).toMatchObject({ title: "Title", summary: "Abstract", detail: "Abstract", points: [], link: "/en/2026/sessions/2026-AIM300" });
  });

  it("reports an unknown key and rejects a malformed one", async () => {
    expect(await run("get_session", { key: "2026-NOPE" })).toEqual({ error: "not found" });
    expect((await run("get_session", { key: "../x" })).error).toMatch(/key/);
    expect((await run("get_session", {})).error).toMatch(/key/);
    expect((await run("get_session", { key: "2019-ABC" })).error).toMatch(/year/);
  });
});

describe("search_whats_new", () => {
  it("lists the newest first in the chosen language", async () => {
    const out = await run("search_whats_new", {}, "ko");
    expect(out.total).toBe(3);
    expect(out.items.map((i: { date: string }) => i.date)).toEqual(["2026-11-20", "2026-11-10", "2026-11-01"]);
    expect(out.items[0]).toEqual({ date: "2026-11-20", title: "한글 b", summary: "요약 b", url: "https://example.com/b", page: "/ko/2026/whats-new/b", categories: ["ai"] });
  });

  it("gives the site's page in the request language and year next to the AWS address", async () => {
    const en = await run("search_whats_new", { year: 2025 }, "en");
    for (const entry of en.items) {
      expect(entry.page).toBe(`/en/2025/whats-new/${entry.url.split("/").pop()}`);
      expect(entry.url).toMatch(/^https:\/\/example\.com\//);
    }
  });

  it("describes page as the site's write-up and url as the AWS original", () => {
    const tool = TOOLS.find((entry) => entry.name === "search_whats_new");
    expect(tool?.description).toContain("`page` is this site's write-up of the announcement and `url` is the AWS original");
  });

  it("filters by words and category and applies limit", async () => {
    expect((await run("search_whats_new", { query: "bedrock" })).total).toBe(1);
    expect((await run("search_whats_new", { category: "compute" })).total).toBe(2);
    expect((await run("search_whats_new", { limit: 1 })).items).toHaveLength(1);
    expect((await run("search_whats_new", { category: "zzz" })).error).toMatch(/compute, ai/);
  });
});

describe("aws_knowledge", () => {
  it("returns the search text and needs a query", async () => {
    expect(await runTool("aws_knowledge", { query: "Lambda limits" }, ctx())).toBe("docs for Lambda limits");
    expect((await run("aws_knowledge", {})).error).toMatch(/query/);
  });
});

describe("runTool", () => {
  it("names the tools when the name is unknown", async () => {
    expect((await run("delete_everything", {})).error).toMatch(/search_sessions/);
  });

  it("rejects input that is not an object", async () => {
    expect((await run("get_session", "2026-AIM300")).error).toMatch(/object/);
    expect((await run("search_sessions", [1])).error).toMatch(/object/);
  });

  it("treats missing input as empty", async () => {
    expect((await run("search_sessions", undefined)).total).toBe(sessions.length);
  });

  it("cuts a long list by item and keeps it valid JSON", async () => {
    const big = fakeContent();
    big.index = async (year, lang) => ({
      ...(await fakeContent().index(year, lang)),
      sessions: Array.from({ length: 10 }, (_, i) => session(`2026-LONG${i}`, { oneLine: "x".repeat(900) })),
    });
    const text = await runTool("search_sessions", { limit: 10 }, { ...ctx(), content: big });
    expect(text.length).toBeLessThanOrEqual(6000);
    const out = JSON.parse(text);
    expect(out.total).toBe(10);
    expect(out.sessions.length).toBeGreaterThan(0);
    expect(out.omitted).toBe(10 - out.sessions.length);
    expect(out.sessions.every((s: { link: string }) => s.link.startsWith("/en/2026/sessions/"))).toBe(true);
  });

  it("leaves out nothing and reports no omission when a list fits", async () => {
    expect((await run("search_whats_new", {})).omitted).toBeUndefined();
  });

  it("shrinks the write-up of a long session and keeps the other fields", async () => {
    const big = fakeContent();
    big.session = async () => ({
      ...detail,
      detail: { ko: "😀".repeat(4000), en: null },
      chapters: Array.from({ length: 150 }, (_, i) => ({ startSec: i, title: { ko: `장 ${i}`, en: "c" } })),
    }) as never;
    const text = await runTool("get_session", { key: "2026-AIM300" }, { ...ctx("ko"), content: big });
    expect(text.length).toBeLessThanOrEqual(6000);
    const out = JSON.parse(text);
    expect(out.link).toBe("/ko/2026/sessions/2026-AIM300");
    expect(out.chapters).toHaveLength(150);
    expect(out.summary).toBe("요약글");
    expect(out.detail.endsWith(" [cut]")).toBe(true);
    expect(out.detail.slice(0, -6)).toMatch(/^(?:😀)*$/u);
  });

  it("cuts knowledge text at the limit without splitting an emoji", async () => {
    const text = "a".repeat(5993) + "😀".repeat(20);
    const out = await runTool("aws_knowledge", { query: "x" }, { ...ctx(), knowledge: async () => text });
    expect(out.length).toBeLessThanOrEqual(6000);
    expect(out.endsWith(" [cut]")).toBe(true);
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    expect(await runTool("aws_knowledge", { query: "x" }, { ...ctx(), knowledge: async () => "short" })).toBe("short");
  });

  it("accepts year, level and limit given as digit strings", async () => {
    expect((await run("search_sessions", { year: "2026", level: "200", limit: "1" })).total).toBe(1);
    expect((await run("search_whats_new", { year: "2026", limit: "2" })).items).toHaveLength(2);
    expect((await run("search_sessions", { year: "20x6" })).error).toMatch(/year/);
  });

  it("turns a thrown failure into a short error without its details", async () => {
    const broken = { ...ctx(), content: { ...fakeContent(), index: async () => { throw new Error("S3 secret detail"); } } };
    expect(JSON.parse(await runTool("search_sessions", {}, broken))).toEqual({ error: "the tool failed" });
    const down = { ...ctx(), knowledge: async () => { throw new Error("mcp down"); } };
    expect(JSON.parse(await runTool("aws_knowledge", { query: "x" }, down))).toEqual({ error: "the tool failed" });
  });
});

describe("mcpKnowledge", () => {
  const fake = (callTool: () => Promise<{ isError?: boolean; content?: unknown }>) => {
    const client = { connect: vi.fn(async () => undefined), callTool: vi.fn(callTool), close: vi.fn(async () => undefined) };
    return { client, search: mcpKnowledge("https://example.invalid", () => client) };
  };

  it("joins the text parts, asks for four results and closes", async () => {
    const { client, search } = fake(async () => ({ content: [{ type: "text", text: "one" }, { type: "image" }, { type: "text", text: "two" }] }));
    expect(await search("lambda")).toBe("one\ntwo");
    expect(client.callTool).toHaveBeenCalledWith("aws___search_documentation", { search_phrase: "lambda", limit: 4 });
    expect(client.close).toHaveBeenCalledTimes(1);
  });

  it("throws on a tool error, so runTool answers the tool failed", async () => {
    const { client, search } = fake(async () => ({ isError: true, content: [{ type: "text", text: "bad" }] }));
    await expect(search("x")).rejects.toThrow();
    expect(client.close).toHaveBeenCalled();
    const text = await runTool("aws_knowledge", { query: "x" }, { ...ctx(), knowledge: search });
    expect(JSON.parse(text)).toEqual({ error: "the tool failed" });
  });

  it("answers an empty result with an empty list", async () => {
    expect(await fake(async () => ({ content: [] })).search("x")).toBe('{"results":[]}');
    expect(await fake(async () => ({})).search("x")).toBe('{"results":[]}');
  });

  it("gives up after eight seconds", async () => {
    vi.useFakeTimers();
    try {
      const { client, search } = fake(() => new Promise(() => undefined));
      const pending = expect(search("x")).rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(8000);
      await pending;
      expect(client.close).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
