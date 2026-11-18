import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { GetObjectCommand, type S3Client } from "@aws-sdk/client-s3";

import { KEY_PATTERN, type Lang, type Year } from "@/lib/site";
import type { IndexFile, SessionDetail, WhatsNewFile } from "@/lib/types";

export interface ContentSource {
  index(year: Year, lang: Lang): Promise<IndexFile>;
  whatsNew(year: Year): Promise<WhatsNewFile>;
  /** null when the file does not exist */
  session(year: Year, key: string): Promise<SessionDetail | null>;
}

/** Reads a file by its path under the data root ("data/2026/index.ko.json"). A missing file gives null. */
export type ReadFile = (path: string) => Promise<string | null>;

const LIST_TTL_MS = 5 * 60 * 1000;
const MAX_SESSIONS = 200;

type Entry<T> = { at: number; value: Promise<T> };

/** A content source that keeps lists for five minutes and up to 200 session files in memory. */
export function cachedContent(read: ReadFile, now: () => number = Date.now): ContentSource {
  const lists = new Map<string, Entry<unknown>>();
  const sessions = new Map<string, Entry<SessionDetail | null>>();

  async function readJson<T>(path: string): Promise<T> {
    const text = await read(path);
    if (text === null) throw new Error(`missing content file: ${path}`);
    return JSON.parse(text) as T;
  }

  function listed<T>(path: string): Promise<T> {
    const hit = lists.get(path);
    if (hit && now() - hit.at < LIST_TTL_MS) return hit.value as Promise<T>;
    const value = readJson<T>(path);
    lists.set(path, { at: now(), value });
    // A failed read must not stay in the cache.
    value.catch(() => {
      if (lists.get(path)?.value === value) lists.delete(path);
    });
    return value;
  }

  return {
    index: (year, lang) => listed<IndexFile>(`data/${year}/index.${lang}.json`),
    whatsNew: (year) => listed<WhatsNewFile>(`data/whatsnew/${year}.json`),
    session(year, key) {
      if (!KEY_PATTERN.test(key)) return Promise.resolve(null);
      const hit = sessions.get(key);
      if (hit && now() - hit.at < LIST_TTL_MS) return hit.value;
      // Stored before it is awaited, so concurrent calls share one read. A miss (null) is kept too.
      const value = read(`data/${year}/sessions/${key}.json`)
        .catch((error: unknown) => {
          // Without list permission S3 answers "denied" for a key that does not exist. For one session file
          // that means "not found"; the lists above still fail loudly when access is really missing.
          const failure = error as { name?: string; $metadata?: { httpStatusCode?: number } };
          if (failure?.name === "AccessDenied" || failure?.$metadata?.httpStatusCode === 403) return null;
          throw error;
        })
        .then((text) => (text === null ? null : (JSON.parse(text) as SessionDetail)));
      sessions.delete(key);
      sessions.set(key, { at: now(), value });
      while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value as string);
      value.catch(() => {
        if (sessions.get(key)?.value === value) sessions.delete(key);
      });
      return value;
    },
  };
}

/** Reads "public/" + path from a bucket. A missing object gives null. */
export function s3Reader(client: Pick<S3Client, "send">, bucket: string): ReadFile {
  return async (path) => {
    try {
      const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: `public/${path}` }));
      return (await out.Body?.transformToString("utf-8")) ?? null;
    } catch (error) {
      const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === "NoSuchKey" || err.$metadata?.httpStatusCode === 404) return null;
      throw error;
    }
  };
}

/** Reads root + "/" + path from a local folder. A missing file gives null. */
export function folderReader(root: string): ReadFile {
  return async (path) => {
    if (path.split("/").includes("..")) return null;
    try {
      return await readFile(join(root, path), "utf-8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  };
}
