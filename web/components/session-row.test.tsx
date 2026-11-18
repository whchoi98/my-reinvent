import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { session, slot } from "@/lib/fixtures";
import { makeLabels } from "@/lib/labels";
import { text } from "@/lib/text";

import { SessionRow } from "./session-row";

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const label = makeLabels({ topic: [], service: [], role: [], industry: [], interest: [{ id: "agentic-ai", label: "에이전트형 AI" }],
  type: [{ id: "chalk-talk", label: "초크 토크" }, { id: "keynote", label: "키노트" }],
  venue: [{ id: "venetian", label: "Venetian" }], level: [], day: [] });

describe("SessionRow", () => {
  it("shows code, level, title, time and reasons", () => {
    const html = renderToStaticMarkup(<SessionRow lang="ko" year={2026} label={label} t={text("ko")} showOneLine
      session={session("AIM331", { type: "chalk-talk", newLaunch: true, oneLine: "한 줄 소개",
        times: [slot("2026-11-30", "16:00", "17:00"), slot("2026-12-02", "09:00", "10:00")] })}
      why={[{ kind: "level", values: ["300"] }, { kind: "interest", values: ["agentic-ai"] }]} />);
    expect(html).toContain('href="/ko/2026/sessions/2026-AIM331"');
    expect(html).toContain('<span class="code">AIM331</span>');
    expect(html).toContain('aria-label="수준 300"');
    expect(html).toContain("Title AIM331");
    expect(html).toContain("한 줄 소개");
    expect(html).toContain("초크 토크");
    expect(html).toContain("11.30 (월) 16:00");
    expect(html).toContain("Venetian");
    expect(html).toContain("2회 진행");
    expect(html).toContain("신규 출시");
    expect(html).toContain("<b>수준</b> 300");
    expect(html).toContain("<b>관심사</b> 에이전트형 AI");
  });

  it("shows the slot of the given day instead of the earliest one", () => {
    const html = renderToStaticMarkup(<SessionRow lang="ko" year={2026} label={label} t={text("ko")} day="2026-12-02"
      session={session("AIM331", { times: [slot("2026-11-30", "16:00", "17:00"), slot("2026-12-02", "09:00", "10:00")] })} />);
    expect(html).toContain("12.02 (수) 09:00");
    expect(html).not.toContain("11.30 (월) 16:00");
  });

  it("draws the pin button with the title in its name", () => {
    const html = renderToStaticMarkup(<SessionRow lang="ko" year={2026} label={label} t={text("ko")} pin session={session("AIM331")} />);
    expect(html).toMatch(/<button type="button" class="pin" aria-pressed="false"[^>]*>/);
    expect(html).toContain('<span class="sr">Title AIM331 </span>담기');
    expect(html).not.toContain("aria-label=\"Title AIM331");
  });

  it("uses the type as the chip of a session without a code and shows the video length", () => {
    const html = renderToStaticMarkup(<SessionRow lang="ko" year={2025} label={label} t={text("ko")}
      session={session("x", { key: "2025-yt-abc", code: null, type: "keynote", level: null, video: { id: "abc", durationSec: 7325 } })} />);
    expect(html).toContain('<span class="code">키노트</span>');
    expect(html).toContain("2:02:05");
    expect(html).not.toContain('class="lv"');
    expect(html).not.toContain('class="one"');
  });
});
