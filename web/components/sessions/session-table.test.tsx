import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { session, slot } from "@/lib/fixtures";
import { makeLabels } from "@/lib/labels";
import { text } from "@/lib/text";

import { SessionTable } from "./session-table";

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const label = makeLabels({ topic: [], service: [], role: [], industry: [], interest: [], level: [], day: [],
  type: [{ id: "chalk-talk", label: "초크 토크" }, { id: "keynote", label: "Keynote" }], venue: [{ id: "mgm-grand", label: "MGM Grand" }] });

const heads = (html: string) => [...html.matchAll(/<th scope="col">([^<]*)<\/th>/g)].map((match) => match[1]);

describe("SessionTable", () => {
  it("shows when and where in a year with a schedule, on the chosen day", () => {
    const html = renderToStaticMarkup(<SessionTable lang="ko" year={2026} label={label} t={text("ko")} day="2026-12-02" sessions={[
      session("AIM331", { type: "chalk-talk", level: 500, newLaunch: true,
        times: [slot("2026-11-30", "16:00", "17:00"), slot("2026-12-02", "09:00", "10:00", "mgm-grand")] }),
    ]} />);
    expect(heads(html)).toEqual(["코드", "제목", "수준", "유형", "일시", "장소", "담기"]);
    expect(html).toContain('<td class="mono">AIM331</td>');
    expect(html).toContain('<a href="/ko/2026/sessions/2026-AIM331">Title AIM331</a><span class="new">신규 출시</span>');
    expect(html).toContain('aria-label="수준 500"');
    expect(html).toContain("<td>초크 토크</td>");
    expect(html).toContain('<span class="mono">12.02 (수) 09:00</span><div class="meta">2회 진행</div>');
    expect(html).toContain("<td>MGM Grand</td>");
    expect(html).toContain('class="pin"');
  });

  it("shows the video length in a year of videos and leaves an empty code cell", () => {
    const html = renderToStaticMarkup(<SessionTable lang="en" year={2025} label={label} t={text("en")} sessions={[
      session("x", { key: "2025-yt-abc", code: null, type: "keynote", level: null, video: { id: "abc", durationSec: 7325 } }),
    ]} />);
    expect(heads(html)).toEqual(["Code", "Title", "Level", "Type", "Length", "Save"]);
    expect(html).toContain('<td class="mono"></td>');
    expect(html).toContain('<td class="mono">2:02:05</td>');
    expect(html).not.toContain('class="lv"');
  });
});
