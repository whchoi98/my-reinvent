import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

import { PROMPT_VERSION, runAgent, type ChatModel } from "./agent";
import { bedrockModel, chatModelFromEnv } from "./bedrock";
import { cachedContent, folderReader, s3Reader, type ContentSource } from "./content";
import { DynamoStore, MemoryStore, answerKey, daysKey, microUsd, visitorId } from "./store";
import { mcpKnowledge, runTool, type KnowledgeSearch } from "./tools";
import type { ChatErrorCode, ChatEvent, ChatStore } from "./types";
import { clientIp, parseChatRequest } from "./validate";

export type ChatDeps = {
  store: ChatStore;
  model: ChatModel;
  content: ContentSource;
  knowledge: KnowledgeSearch;
  now: () => Date;
  /** Keys the visitor hash. Empty only in local development. */
  hashSecret: string;
};

export type Limits = { perWindow: number; windowSec: number; dailyUsd: number; cacheTtlSec: number };
export const LIMITS: Limits = { perWindow: 20, windowSec: 600, dailyUsd: 10, cacheTtlSec: 86400 };

const positive = (value: string | undefined, fallback: number): number => {
  const n = Number(value);
  return value !== undefined && value.trim() !== "" && Number.isFinite(n) && n > 0 ? n : fallback;
};

/** The limits with any environment overrides applied. */
export function limitsFromEnv(env: Record<string, string | undefined> = process.env): Limits {
  return {
    perWindow: positive(env.CHAT_IP_LIMIT, LIMITS.perWindow),
    windowSec: positive(env.CHAT_IP_WINDOW_SEC, LIMITS.windowSec),
    dailyUsd: positive(env.CHAT_DAILY_BUDGET_USD, LIMITS.dailyUsd),
    cacheTtlSec: positive(env.CHAT_CACHE_TTL_SEC, LIMITS.cacheTtlSec),
  };
}

/** Today's spend as this process knows it, so the budget still holds when the store cannot be read. */
let localSpend = { day: "", micro: 0 };

function addLocalSpend(day: string, micro: number): void {
  if (localSpend.day !== day) localSpend = { day, micro: 0 };
  localSpend.micro += micro;
}

const localSpendOn = (day: string): number => (localSpend.day === day ? localSpend.micro : 0);

/** For tests: forgets the process-wide tally. */
export function resetLocalSpend(): void {
  localSpend = { day: "", micro: 0 };
}

/** Logs the kind of failure with the error's name and message. Never the question, the answer or an address. */
function logFailure(kind: string, error: unknown): void {
  const err = error as { name?: unknown; message?: unknown } | null;
  console.error(`chat: ${kind}: ${String(err?.name ?? "Error")}: ${String(err?.message ?? "")}`);
}

/** Runs a store call whose failure must not stop the answer. */
async function lenient<T>(kind: string, work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    logFailure(kind, error);
    return undefined;
  }
}

export async function handleChat(
  raw: string,
  forwardedFor: string | null,
  deps: ChatDeps,
  signal?: AbortSignal,
): Promise<{ status: 400 | 429 | 503; code: ChatErrorCode } | { status: 200; stream: ReadableStream<Uint8Array> }> {
  const request = parseChatRequest(raw);
  if (!request) return { status: 400, code: "invalid" };

  const limits = limitsFromEnv();
  const now = deps.now();
  const day = now.toISOString().slice(0, 10);
  const visitor = visitorId(clientIp(forwardedFor), day, deps.hashSecret);
  const window = Math.floor(now.getTime() / 1000 / limits.windowSec);

  const count = await lenient("rate limit", () => deps.store.countRequest(visitor, window, limits.windowSec * 2));
  if (count !== undefined && count > limits.perWindow) return { status: 429, code: "rate" };

  // Only a first question without preferences is cached: a visitor controls the history they send.
  const cacheable = request.messages.length === 1 && request.prefs === undefined;
  const key = cacheable ? answerKey(request.lang, request.messages[0].content, daysKey(now), PROMPT_VERSION) : "";
  const hit = cacheable ? await lenient("cache read", () => deps.store.cachedAnswer(key)) : undefined;

  // A cache hit costs nothing, so it is answered even when the budget is used up.
  if (!hit) {
    // The larger of the two: what the store says and what this process spent itself (a failed write is in neither store nor reply).
    const stored = (await lenient("budget", () => deps.store.spentToday(day))) ?? 0;
    const spent = Math.max(stored, localSpendOn(day));
    if (spent >= limits.dailyUsd * 1_000_000) return { status: 503, code: "budget" };
  }

  const encoder = new TextEncoder();
  let closed = false;
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const emit = (event: ChatEvent) => {
    if (closed) return;
    try {
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
    } catch {
      closed = true;
    }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    try {
      controller.close();
    } catch {
      // already closed by the consumer
    }
  };

  const work = async () => {
    if (hit) {
      emit({ type: "text", text: hit });
      emit({ type: "done", cached: true });
      return;
    }
    let inputTokens = 0;
    let outputTokens = 0;
    const record = async () => {
      const micro = microUsd(inputTokens, outputTokens);
      inputTokens = 0;
      outputTokens = 0;
      if (micro === 0) return;
      addLocalSpend(day, micro);
      await lenient("spend", () => deps.store.addSpend(day, micro));
    };
    try {
      const result = await runAgent({
        model: deps.model,
        request,
        now,
        runTool: (name, input) => runTool(name, input, { content: deps.content, knowledge: deps.knowledge, lang: request.lang }),
        emit,
        signal,
        onUsage: (input, output) => {
          inputTokens += input;
          outputTokens += output;
        },
      });
      await record();
      if (signal?.aborted || closed) return;
      if (cacheable && result.clean && result.answer.trim() !== "") {
        await lenient("cache write", () => deps.store.rememberAnswer(key, result.answer, limits.cacheTtlSec));
      }
      emit({ type: "done", cached: false });
    } catch (error) {
      logFailure("agent", error);
      await record();
      emit({ type: "error", code: "failed" });
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
      void work().finally(close);
    },
    cancel() {
      closed = true;
    },
  });
  return { status: 200, stream };
}

let cached: ChatDeps | undefined;

/** Built on the first call and kept for the process. Missing environment variables never throw here. */
export function productionDeps(): ChatDeps {
  if (cached) return cached;
  const region = process.env.AWS_REGION || "ap-northeast-2";
  const table = process.env.CHAT_TABLE;
  const bucket = process.env.CONTENT_BUCKET;
  const dir = process.env.CHAT_CONTENT_DIR;
  const store: ChatStore = table ? new DynamoStore(DynamoDBDocumentClient.from(new DynamoDBClient({ region })), table) : new MemoryStore();
  const read = bucket
    ? s3Reader(new S3Client({ region }), bucket)
    : dir
      ? folderReader(dir)
      : async () => {
          throw new Error("no content source is configured");
        };
  if (process.env.NODE_ENV === "production") {
    if (!table) console.error("chat: CHAT_TABLE is not set; limits and cached answers are kept per process");
    if (!process.env.CHAT_HASH_SECRET) console.error("chat: CHAT_HASH_SECRET is not set; visitor hashes are unkeyed");
  }
  cached = {
    store,
    model: bedrockModel(region, chatModelFromEnv(process.env.CHAT_MODEL)),
    content: cachedContent(read),
    knowledge: mcpKnowledge(),
    now: () => new Date(),
    hashSecret: process.env.CHAT_HASH_SECRET ?? "",
  };
  return cached;
}
