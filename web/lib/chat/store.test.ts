import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { DynamoStore, MemoryStore, answerKey as rawKey, daysKey, microUsd, visitorId } from "./store";

const answerKey = (lang: "ko" | "en", question: string) => rawKey(lang, question, "2026-11-18|2026-11-17", "2");

describe("visitorId", () => {
  it("changes with the day and does not contain the address", () => {
    const a = visitorId("203.0.113.9", "2026-11-18", "");
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toContain("203.0.113.9");
    expect(a).not.toBe(visitorId("203.0.113.9", "2026-11-19", ""));
    expect(a).toBe(visitorId("203.0.113.9", "2026-11-18", ""));
    expect(a).not.toBe(visitorId("203.0.113.10", "2026-11-18", ""));
  });
});

describe("keyed visitorId", () => {
  it("depends on the secret and falls back to plain sha256 without one", () => {
    const a = visitorId("1.2.3.4", "2026-11-18", "s1");
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(visitorId("1.2.3.4", "2026-11-18", "s2"));
    expect(a).toBe(visitorId("1.2.3.4", "2026-11-18", "s1"));
    expect(visitorId("1.2.3.4", "2026-11-18", "")).toBe(createHash("sha256").update("1.2.3.4|2026-11-18").digest("hex").slice(0, 32));
  });
});

describe("answerKey", () => {
  it("strips full-width question and exclamation marks", () => {
    expect(answerKey("ko", "뭐야？！")).toBe(answerKey("ko", "뭐야"));
  });

  it("ignores case, spacing and trailing punctuation", () => {
    const key = answerKey("en", "What is  Bedrock");
    expect(key).toMatch(/^[0-9a-f]{40}$/);
    expect(answerKey("en", "  what is bedrock?! ")).toBe(key);
    expect(answerKey("en", "WHAT IS BEDROCK.")).toBe(key);
    expect(answerKey("ko", "베드록이 뭐야。")).toBe(answerKey("ko", "베드록이 뭐야"));
  });

  it("differs by language and by question", () => {
    expect(answerKey("ko", "hello")).not.toBe(answerKey("en", "hello"));
    expect(answerKey("en", "hello")).not.toBe(answerKey("en", "hello there"));
  });
});

describe("answerKey and the day", () => {
  it("changes with the day in either time zone and stays equal within one day", () => {
    const base = daysKey(new Date("2026-11-18T10:00:00Z"));
    expect(base).toBe("2026-11-18|2026-11-18");
    expect(daysKey(new Date("2026-11-18T12:00:00Z"))).toBe(base);
    expect(daysKey(new Date("2026-11-18T16:00:00Z"))).toBe("2026-11-19|2026-11-18"); // Seoul is already the next day
    expect(daysKey(new Date("2026-11-19T09:00:00Z"))).toBe("2026-11-19|2026-11-19");
    expect(rawKey("en", "q", daysKey(new Date("2026-11-18T10:00:00Z")), "2")).toBe(rawKey("en", "q", daysKey(new Date("2026-11-18T12:00:00Z")), "2"));
    expect(rawKey("en", "q", base, "2")).not.toBe(rawKey("en", "q", daysKey(new Date("2026-11-18T16:00:00Z")), "2"));
    expect(rawKey("en", "q", base, "2")).not.toBe(rawKey("en", "q", daysKey(new Date("2026-11-19T09:00:00Z")), "2"));
  });
});

describe("answerKey and the prompt", () => {
  it("changes with the version of the prompt, so an answer written under other rules is not served", () => {
    const days = "2026-11-18|2026-11-18";
    expect(rawKey("en", "How do I get to MGM Grand?", days, "2")).not.toBe(rawKey("en", "How do I get to MGM Grand?", days, "3"));
    expect(rawKey("en", "How do I get to MGM Grand?", days, "2")).toBe(rawKey("en", "how do i get to mgm grand", days, "2"));
  });
});

describe("microUsd", () => {
  it("prices tokens and rounds up", () => {
    expect(microUsd(15000, 600)).toBe(1800);
    expect(microUsd(1, 0)).toBe(1);
    expect(microUsd(0, 0)).toBe(0);
  });
});

describe("microUsd guards", () => {
  it("returns 0 for non-finite or negative counts", () => {
    expect(microUsd(Number.NaN, 10)).toBe(0);
    expect(microUsd(10, Infinity)).toBe(0);
    expect(microUsd(-1, 10)).toBe(0);
    expect(microUsd(10, -1)).toBe(0);
  });
});

describe("MemoryStore", () => {
  it("counts requests per visitor and window, and forgets after the ttl", async () => {
    let now = 1_000_000;
    const store = new MemoryStore(() => now);
    expect(await store.countRequest("v", 1, 60)).toBe(1);
    expect(await store.countRequest("v", 1, 60)).toBe(2);
    expect(await store.countRequest("v", 2, 60)).toBe(1);
    expect(await store.countRequest("w", 1, 60)).toBe(1);
    now += 61_000;
    expect(await store.countRequest("v", 1, 60)).toBe(1);
  });

  it("sums spend per day", async () => {
    const store = new MemoryStore();
    expect(await store.spentToday("2026-11-18")).toBe(0);
    await store.addSpend("2026-11-18", 100);
    await store.addSpend("2026-11-18", 50);
    await store.addSpend("2026-11-19", 7);
    expect(await store.spentToday("2026-11-18")).toBe(150);
    expect(await store.spentToday("2026-11-19")).toBe(7);
  });

  it("returns a cached answer until it expires", async () => {
    let now = 1_000_000;
    const store = new MemoryStore(() => now);
    expect(await store.cachedAnswer("k")).toBeNull();
    await store.rememberAnswer("k", "answer", 100);
    expect(await store.cachedAnswer("k")).toBe("answer");
    now += 101_000;
    expect(await store.cachedAnswer("k")).toBeNull();
  });
});

type Sent = { name: string; input: Record<string, unknown> };

function fake(replies: unknown[] = []) {
  const sent: Sent[] = [];
  const client = {
    send: async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
      sent.push({ name: command.constructor.name, input: command.input });
      return replies.shift() ?? {};
    },
  };
  return { sent, client: client as never };
}

describe("DynamoStore", () => {
  const now = () => 1_700_000_000_000;
  const sec = 1_700_000_000;

  it("adds one request and returns the new count", async () => {
    const { sent, client } = fake([{ Attributes: { n: 3 } }]);
    const count = await new DynamoStore(client, "t", now).countRequest("vis", 42, 600);
    expect(count).toBe(3);
    expect(sent[0].name).toBe("UpdateCommand");
    expect(sent[0].input).toMatchObject({
      TableName: "t",
      Key: { pk: "rate#vis#42" },
      UpdateExpression: "ADD n :one SET expiresAt = :ttl",
      ExpressionAttributeValues: { ":one": 1, ":ttl": sec + 600 },
      ReturnValues: "UPDATED_NEW",
    });
  });

  it("reads and adds the daily spend", async () => {
    const { sent, client } = fake([{ Item: { pk: "spend#d", n: 900 } }, {}, {}]);
    const store = new DynamoStore(client, "t", now);
    expect(await store.spentToday("2026-11-18")).toBe(900);
    expect(await store.spentToday("2026-11-19")).toBe(0);
    await store.addSpend("2026-11-18", 25);
    expect(sent[0].name).toBe("GetCommand");
    expect(sent[0].input).toMatchObject({ TableName: "t", Key: { pk: "spend#2026-11-18" } });
    expect(sent[2].name).toBe("UpdateCommand");
    expect(sent[2].input).toMatchObject({
      Key: { pk: "spend#2026-11-18" },
      UpdateExpression: "ADD n :amount SET expiresAt = :ttl",
      ExpressionAttributeValues: { ":amount": 25, ":ttl": sec + 2 * 86400 },
    });
  });

  it("stores and reads answers, ignoring expired ones", async () => {
    const { sent, client } = fake([{}, { Item: { answer: "hi", expiresAt: sec + 10 } }, { Item: { answer: "old", expiresAt: sec - 1 } }, {}]);
    const store = new DynamoStore(client, "t", now);
    await store.rememberAnswer("k", "hi", 86400);
    expect(sent[0].name).toBe("PutCommand");
    expect(sent[0].input).toMatchObject({ TableName: "t", Item: { pk: "answer#k", answer: "hi", expiresAt: sec + 86400 } });
    expect(await store.cachedAnswer("k")).toBe("hi");
    expect(sent[1].name).toBe("GetCommand");
    expect(sent[1].input).toMatchObject({ Key: { pk: "answer#k" } });
    expect(await store.cachedAnswer("k")).toBeNull();
    expect(await store.cachedAnswer("missing")).toBeNull();
  });

  it("throws when the update returns no count", async () => {
    const { client } = fake([{}]);
    await expect(new DynamoStore(client, "t", now).countRequest("v", 1, 60)).rejects.toThrow();
  });

  it("treats an item without a usable expiresAt as expired", async () => {
    const { client } = fake([{ Item: { answer: "x" } }, { Item: { answer: "x", expiresAt: "soon" } }, { Item: { answer: "x", expiresAt: Number.NaN } }]);
    const store = new DynamoStore(client, "t", now);
    expect(await store.cachedAnswer("k")).toBeNull();
    expect(await store.cachedAnswer("k")).toBeNull();
    expect(await store.cachedAnswer("k")).toBeNull();
  });
});
