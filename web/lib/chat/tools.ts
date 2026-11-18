import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { emptyFilters, applyFilters, firstSlot, sortSessions } from "@/lib/filters";
import { filterNews } from "@/lib/news";
import { sessionHref } from "@/lib/nav";
import { MAX_QUERY, cutText } from "@/lib/search";
import { DEFAULT_YEAR, EVENTS, KEY_PATTERN, YEARS, type Lang, type Year } from "@/lib/site";

import type { ContentSource } from "./content";
import type { ToolName } from "./types";

export type ToolDefinition = { name: ToolName; description: string; input_schema: object };
export type KnowledgeSearch = (query: string) => Promise<string>;
export type ToolContext = { content: ContentSource; knowledge: KnowledgeSearch; lang: Lang };

const MAX_RESULT = 6000;
const MAX_DETAIL = 5000;
const DEFAULT_LIMIT = 6;
const MAX_LIMIT = 10;
const KNOWLEDGE_TIMEOUT_MS = 8000;
const KNOWLEDGE_URL = "https://knowledge-mcp.global.api.aws";

const yearProperty = { type: "integer", enum: [2026, 2025], description: "Event year. Default 2026." };
const limitProperty = { type: "integer", minimum: 1, maximum: MAX_LIMIT, description: `How many results to return. Default ${DEFAULT_LIMIT}, at most ${MAX_LIMIT}.` };

export const TOOLS: ToolDefinition[] = [
  {
    name: "search_sessions",
    description:
      "Searches the re:Invent session list. Use it to find sessions by words, topic, level, type or day, and to answer what is on a given day. " +
      "Words must all match the title, one-line summary, code, speakers or services. `topic` and `type` are ids from the list's facets (for example `generative-ai`, `breakout-session`). " +
      "Returns the total match count and up to `limit` sessions with their keys and links; call get_session for details.",
    input_schema: {
      type: "object",
      properties: {
        year: yearProperty,
        query: { type: "string", description: "Words to search for, such as a service name or a session code." },
        topic: { type: "string", description: "A topic id from the facets." },
        level: { type: "integer", enum: [100, 200, 300, 400, 500], description: "Session level." },
        type: { type: "string", description: "A session type id from the facets." },
        day: { type: "string", description: "A day as YYYY-MM-DD (2026 only; the 2025 list has no schedule)." },
        limit: limitProperty,
      },
    },
  },
  {
    name: "get_session",
    description:
      "Gets one session in detail: speakers, times, summary, key points, chapters and a longer write-up. " +
      "Use it after search_sessions when the user asks what a session covers or who presents it. " +
      "`key` is the session key from a search result, such as 2026-ANT319 or 2025-AIM331.",
    input_schema: {
      type: "object",
      properties: { key: { type: "string", description: "A session key such as 2026-ANT319." } },
      required: ["key"],
    },
  },
  {
    name: "search_whats_new",
    description:
      "Searches the What's New list of AWS announcements around re:Invent. Use it when the user asks about launches or announcements. " +
      "`category` is a category id from the What's New file. Returns the total and up to `limit` items with date, title, summary and the announcement URL.",
    input_schema: {
      type: "object",
      properties: {
        year: yearProperty,
        query: { type: "string", description: "Words to search for, such as a product name." },
        category: { type: "string", description: "A category id." },
        limit: limitProperty,
      },
    },
  },
  {
    name: "aws_knowledge",
    description:
      "Searches the official AWS documentation. Use it only for questions about how an AWS service works or what it offers, which the session and What's New tools cannot answer. " +
      "`query` is a short search phrase in English. Returns documentation excerpts with their URLs.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "A short English search phrase." } },
      required: ["query"],
    },
  },
];

class ToolInputError extends Error {}

const fail = (message: string): never => {
  throw new ToolInputError(message);
};

const asObject = (input: unknown): Record<string, unknown> =>
  typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : fail("input must be an object");

function optionalText(input: Record<string, unknown>, name: string): string {
  const value = input[name];
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return fail(`${name} must be a string`);
  return cutText(value.trim(), MAX_QUERY);
}

function yearOf(input: Record<string, unknown>): Year {
  const value = input.year;
  if (value === undefined || value === null) return DEFAULT_YEAR;
  const year = YEARS.find((candidate) => candidate === value);
  return year ?? fail(`year must be one of ${YEARS.join(", ")}`);
}

/** A number outside 1..10 is pulled in range; anything that is not a whole number is an error. */
function limitOf(input: Record<string, unknown>): number {
  const value = input.limit;
  if (value === undefined || value === null) return DEFAULT_LIMIT;
  if (typeof value !== "number" || !Number.isInteger(value)) return fail("limit must be a whole number from 1 to 10");
  return Math.min(MAX_LIMIT, Math.max(1, value));
}

/** The compact JSON a tool returns, cut at 6,000 characters. */
function pack(value: unknown): string {
  return JSON.stringify(value).slice(0, MAX_RESULT);
}

async function searchSessions(input: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  const year = yearOf(input);
  const query = optionalText(input, "query");
  const topic = optionalText(input, "topic");
  const type = optionalText(input, "type");
  const day = optionalText(input, "day");
  const limit = limitOf(input);
  let level = "";
  if (input.level !== undefined && input.level !== null) {
    if (![100, 200, 300, 400, 500].includes(input.level as number)) return fail("level must be 100, 200, 300, 400 or 500");
    level = String(input.level);
  }
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return fail("day must look like 2026-12-01");

  const index = await ctx.content.index(year, ctx.lang);
  const known = (facet: "topic" | "type", value: string) => index.facets[facet].some((option) => option.id === value);
  if (topic && !known("topic", topic)) {
    return fail(`unknown topic "${topic}"; use one of: ${index.facets.topic.map((option) => option.id).join(", ")}`);
  }
  if (type && !known("type", type)) {
    return fail(`unknown type "${type}"; use one of: ${index.facets.type.map((option) => option.id).join(", ")}`);
  }

  const filters = emptyFilters();
  filters.q = query;
  if (topic) filters.facets.topic = [topic];
  if (type) filters.facets.type = [type];
  if (level) filters.facets.level = [level];
  if (day) filters.facets.day = [day];
  const matched = applyFilters(index.sessions, filters, new Set());
  const sorted = sortSessions(matched, EVENTS[year].hasSchedule ? "time" : "code", { day: day || undefined });

  return pack({
    total: matched.length,
    sessions: sorted.slice(0, limit).map((session) => {
      const slot = firstSlot(session, day || undefined);
      return {
        key: session.key,
        code: session.code,
        title: session.title,
        oneLine: session.oneLine,
        type: session.type,
        level: session.level,
        topics: session.topics,
        when: slot ? { date: slot.date, start: slot.start, venue: slot.venue, room: slot.room } : null,
        hasDetail: session.hasDetail,
        link: sessionHref(ctx.lang, year, session.key),
      };
    }),
  });
}

async function getSession(input: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  const key = input.key;
  if (typeof key !== "string" || !KEY_PATTERN.test(key)) return fail("key must look like 2026-ANT319 or 2025-yt-<videoId>");
  const year = YEARS.find((candidate) => String(candidate) === key.slice(0, 4));
  if (!year) return fail(`the year in the key must be one of ${YEARS.join(", ")}`);
  const session = await ctx.content.session(year, key);
  if (!session) return pack({ error: "not found" });
  const lang = ctx.lang;
  const summary = session.summary?.[lang] ?? null;
  return pack({
    key: session.key,
    title: session.title[lang],
    oneLine: session.oneLine?.[lang] ?? null,
    type: session.type,
    level: session.level,
    speakers: session.speakers.map((speaker) => (speaker.company ? `${speaker.name} (${speaker.company})` : speaker.name)),
    times: session.times,
    summary: summary?.text ?? session.abstract[lang],
    points: summary?.points ?? [],
    chapters: session.chapters.map((chapter) => ({ at: chapter.startSec, title: chapter.title[lang] })),
    detail: (session.detail?.[lang] ?? session.abstract[lang]).slice(0, MAX_DETAIL),
    link: sessionHref(lang, year, session.key),
  });
}

async function searchWhatsNew(input: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  const year = yearOf(input);
  const q = optionalText(input, "query");
  const category = optionalText(input, "category");
  const limit = limitOf(input);
  const file = await ctx.content.whatsNew(year);
  if (category && !file.categories.some((entry) => entry.id === category)) {
    return fail(`unknown category "${category}"; use one of: ${file.categories.map((entry) => entry.id).join(", ")}`);
  }
  const found = filterNews(file.items, { q, category, lang: ctx.lang }).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return pack({
    total: found.length,
    items: found.slice(0, limit).map((item) => ({
      date: item.date,
      title: item.title[ctx.lang],
      summary: item.summary[ctx.lang],
      url: item.url,
      categories: item.categories,
    })),
  });
}

async function awsKnowledge(input: Record<string, unknown>, ctx: ToolContext): Promise<string> {
  const query = optionalText(input, "query");
  if (!query) return fail("query is required");
  return (await ctx.knowledge(query)).slice(0, MAX_RESULT);
}

/** Runs one tool. It never throws: a bad input or a failed call becomes a short JSON error the model can act on. */
export async function runTool(name: string, input: unknown, context: ToolContext): Promise<string> {
  try {
    const args = asObject(input ?? {});
    switch (name) {
      case "search_sessions": return await searchSessions(args, context);
      case "get_session": return await getSession(args, context);
      case "search_whats_new": return await searchWhatsNew(args, context);
      case "aws_knowledge": return await awsKnowledge(args, context);
      default: return fail(`unknown tool "${name.slice(0, 40)}"; use one of: ${TOOLS.map((tool) => tool.name).join(", ")}`);
    }
  } catch (error) {
    if (error instanceof ToolInputError) return JSON.stringify({ error: error.message });
    return JSON.stringify({ error: "the tool failed" });
  }
}

/** Searches the AWS Knowledge MCP server. Connects for each call and closes afterwards; gives up after 8 seconds. */
export function mcpKnowledge(url: string = KNOWLEDGE_URL): KnowledgeSearch {
  return async (query) => {
    const client = new Client({ name: "reinvent-chat", version: "1.0.0" });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const work = (async () => {
        await client.connect(new StreamableHTTPClientTransport(new URL(url)));
        return client.callTool({ name: "aws___search_documentation", arguments: { search_phrase: query, limit: 4 } });
      })();
      work.catch(() => undefined); // a late failure after the timeout is not reported twice
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("the knowledge search timed out")), KNOWLEDGE_TIMEOUT_MS);
      });
      const result = await Promise.race([work, timeout]);
      const content = (result.content ?? []) as { type: string; text?: string }[];
      return content.filter((part) => part.type === "text" && typeof part.text === "string").map((part) => part.text).join("\n");
    } finally {
      clearTimeout(timer);
      await client.close().catch(() => undefined);
    }
  };
}
