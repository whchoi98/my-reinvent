import type { Lang } from "./site";

export type Option<T = string> = { id: T; label: string };

export type Facets = {
  topic: Option[]; service: Option[]; role: Option[]; industry: Option[]; interest: Option[];
  type: Option[]; venue: Option[]; level: Option<number>[]; day: Option[];
};

export type Slot = { date: string; start: string; end: string; venue: string | null; room: string | null };

export type IndexSession = {
  key: string; code: string | null; title: string; oneLine: string;
  type: string | null; level: number | null;
  topics: string[]; services: string[]; roles: string[]; industries: string[]; interests: string[];
  times: Slot[]; speakers: string[];
  video: { id: string; durationSec: number } | null;
  hasDetail: boolean; newLaunch: boolean;
};

export type IndexFile = { year: number; lang: Lang; generatedAt: string; facets: Facets; sessions: IndexSession[] };

/** The facets of an index file without its sessions (public/data/<year>/labels.<lang>.json). */
export type LabelsFile = Omit<IndexFile, "sessions">;

export type Both<T = string> = { ko: T; en: T };
export type Summary = { text: string; points: string[] };

export type SessionDetail = {
  key: string; year: number; code: string | null;
  title: Both; oneLine?: Both; abstract: Both;
  type: string | null; level: number | null;
  tags: { topics: string[]; services: string[]; roles: string[]; industries: string[]; interests: string[] };
  speakers: { name: string; company: string | null; title: string | null }[];
  times: Slot[];
  video: { id: string; url: string; durationSec: number; publishedAt: string; thumb?: string | null } | null;
  summary: Both<Summary | null> | null;
  detail: Both<string | null> | null;
  chapters: { startSec: number; title: Both }[];
  whatsNew: { id: string; relation: "covered" | "related"; reason: Both }[];
  related: string[];
  download: string | null;
  source: { abstract: string; transcript: boolean };
  generated: { model: string; at: string; promptVersion: string } | null;
};

export type NewsItem = {
  id: string; date: string; url: string; title: Both; summary: Both;
  categories: string[]; products: string[];
  sessions: { key: string; relation: "covered" | "related"; reason: Both }[];
};

export type WhatsNewFile = {
  year: number; range: { from: string; to: string };
  categories: { id: string; label: Both; count: number }[];
  items: NewsItem[];
};
