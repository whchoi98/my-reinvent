import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { text } from "@/lib/text";
import type { NewsDetailFile } from "@/lib/types";

import { RelatedNewsList, relatedRows } from "./rail";

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const detail = (id: string, date: string): NewsDetailFile => ({
  id, year: 2026, date, url: "https://aws.amazon.com/x/", title: { ko: `제목 ${id}`, en: `Title ${id}` }, summary: { ko: "", en: "" },
  categories: [], products: [], insight: null, sessions: [],
});
const reason = { ko: "", en: "" };
const links = [
  { id: "a", relation: "covered" as const, reason }, { id: "b", relation: "related" as const, reason }, { id: "c", relation: "related" as const, reason },
];

describe("relatedRows", () => {
  it("skips the announcements whose file is missing and keeps the order and the relations", () => {
    const rows = relatedRows(links, [detail("a", "2026-11-17"), null, detail("c", "2026-11-16")]);
    expect(rows.map((row) => [row.link.id, row.item.title.ko])).toEqual([["a", "제목 a"], ["c", "제목 c"]]);
    expect(relatedRows(links, [null, null, null])).toEqual([]);
  });
});

describe("RelatedNewsList", () => {
  const render = (results: (NewsDetailFile | null)[]) =>
    renderToStaticMarkup(<RelatedNewsList links={links} results={results} lang="ko" year={2026} t={text("ko")} />);

  it("shows the first and third when the second is missing, addressed by the checked link id", () => {
    const html = render([detail("a", "2026-11-17"), null, detail("c", "2026-11-16")]);
    expect(html).toContain('<a href="/ko/2026/whats-new/a">제목 a</a>');
    expect(html).toContain('<a href="/ko/2026/whats-new/c">제목 c</a>');
    expect(html).not.toContain("제목 b");
    expect(html.indexOf("제목 a")).toBeLessThan(html.indexOf("제목 c"));
    expect(html).toContain("세션에서 다룸");
    expect(html).toContain("같은 서비스");
  });

  it("draws nothing when every file is missing", () => {
    expect(render([null, null, null])).toBe("");
  });
});
