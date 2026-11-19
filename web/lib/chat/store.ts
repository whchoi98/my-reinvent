import { createHash, createHmac } from "node:crypto";

import { GetCommand, PutCommand, UpdateCommand, type DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

import type { Lang } from "@/lib/site";

import type { ChatStore } from "./types";

/** Haiku 5.5 list price in dollars per million tokens, which equals micro-dollars per token. */
export const INPUT_MICRO_USD_PER_TOKEN = 0.1;
export const OUTPUT_MICRO_USD_PER_TOKEN = 0.5;
const SPEND_TTL_SEC = 2 * 24 * 60 * 60;

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

/** A per-day pseudonym for a visitor, keyed with a secret (an empty secret is for local development only). The address itself is never stored. */
export function visitorId(ip: string, day: string, secret: string): string {
  const input = `${ip}|${day}`;
  const digest = secret ? createHmac("sha256", secret).update(input).digest("hex") : sha256(input);
  return digest.slice(0, 32);
}

/** The date in Seoul and the date in Las Vegas, the two calendars the answers are written against. */
export function daysKey(now: Date): string {
  const day = (zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return `${day("Asia/Seoul")}|${day("America/Los_Angeles")}`;
}

/**
 * Cache key for a question: case, spacing and trailing punctuation do not matter. `days` ties an answer to the
 * day it was written, `version` (the prompt's PROMPT_VERSION) to the prompt it was written under.
 */
export function answerKey(lang: Lang, question: string, days: string, version: string): string {
  const normal = question.toLowerCase().trim().replace(/\s+/g, " ").replace(/[?!.。？！\s]+$/u, "");
  return sha256(`${lang}|${version}|${days}|${normal}`).slice(0, 40);
}

export function microUsd(inputTokens: number, outputTokens: number): number {
  if (![inputTokens, outputTokens].every((n) => Number.isFinite(n) && n >= 0)) return 0;
  return Math.ceil(inputTokens * INPUT_MICRO_USD_PER_TOKEN + outputTokens * OUTPUT_MICRO_USD_PER_TOKEN);
}

const nowSec = (now: () => number): number => Math.floor(now() / 1000);

/** In-process store for development and tests. */
export class MemoryStore implements ChatStore {
  private counts = new Map<string, { n: number; expiresAt: number }>();
  private spend = new Map<string, number>();
  private answers = new Map<string, { answer: string; expiresAt: number }>();

  constructor(private now: () => number = () => Date.now()) {}

  async countRequest(visitor: string, window: number, ttlSec: number): Promise<number> {
    const key = `${visitor}#${window}`;
    const current = this.counts.get(key);
    const live = current && current.expiresAt > nowSec(this.now) ? current.n : 0;
    const n = live + 1;
    this.counts.set(key, { n, expiresAt: current && live ? current.expiresAt : nowSec(this.now) + ttlSec });
    return n;
  }

  async spentToday(day: string): Promise<number> {
    return this.spend.get(day) ?? 0;
  }

  async addSpend(day: string, microUsd: number): Promise<void> {
    this.spend.set(day, (this.spend.get(day) ?? 0) + microUsd);
  }

  async cachedAnswer(key: string): Promise<string | null> {
    const entry = this.answers.get(key);
    if (!entry) return null;
    if (!(entry.expiresAt > nowSec(this.now))) {
      this.answers.delete(key);
      return null;
    }
    return entry.answer;
  }

  async rememberAnswer(key: string, answer: string, ttlSec: number): Promise<void> {
    this.answers.set(key, { answer, expiresAt: nowSec(this.now) + ttlSec });
  }
}

/** DynamoDB store. One table, partition key `pk`, TTL attribute `expiresAt` (epoch seconds). */
export class DynamoStore implements ChatStore {
  constructor(
    private client: Pick<DynamoDBDocumentClient, "send">,
    private table: string,
    private now: () => number = () => Date.now(),
  ) {}

  async countRequest(visitor: string, window: number, ttlSec: number): Promise<number> {
    const result = await this.client.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { pk: `rate#${visitor}#${window}` },
        UpdateExpression: "ADD n :one SET expiresAt = :ttl",
        ExpressionAttributeValues: { ":one": 1, ":ttl": nowSec(this.now) + ttlSec },
        ReturnValues: "UPDATED_NEW",
      }),
    );
    const count = Number(result.Attributes?.n);
    if (!Number.isFinite(count)) throw new Error("countRequest: the update returned no count");
    return count;
  }

  async spentToday(day: string): Promise<number> {
    const result = await this.client.send(new GetCommand({ TableName: this.table, Key: { pk: `spend#${day}` } }));
    return Number(result.Item?.n ?? 0);
  }

  async addSpend(day: string, microUsd: number): Promise<void> {
    await this.client.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { pk: `spend#${day}` },
        UpdateExpression: "ADD n :amount SET expiresAt = :ttl",
        ExpressionAttributeValues: { ":amount": microUsd, ":ttl": nowSec(this.now) + SPEND_TTL_SEC },
      }),
    );
  }

  async cachedAnswer(key: string): Promise<string | null> {
    const result = await this.client.send(new GetCommand({ TableName: this.table, Key: { pk: `answer#${key}` } }));
    const item = result.Item;
    if (!item || typeof item.answer !== "string") return null;
    if (typeof item.expiresAt !== "number" || !(item.expiresAt > nowSec(this.now))) return null;
    return item.answer;
  }

  async rememberAnswer(key: string, answer: string, ttlSec: number): Promise<void> {
    await this.client.send(
      new PutCommand({
        TableName: this.table,
        Item: { pk: `answer#${key}`, answer, expiresAt: nowSec(this.now) + ttlSec },
      }),
    );
  }
}
