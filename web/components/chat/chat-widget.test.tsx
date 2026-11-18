import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { text } from "@/lib/text";
import type { Lang } from "@/lib/site";

import { ChatPanel, type ChatPanelProps } from "./chat-panel";
import { ChatWidget } from "./chat-widget";

const noop = () => undefined;
const escaped = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/'/g, "&#x27;");
const props = (lang: Lang, extra: Partial<ChatPanelProps> = {}): ChatPanelProps => ({
  lang, messages: [], streaming: false, status: null, error: null,
  box: { x: 100, y: 50, w: 400, h: 560 }, big: false,
  onBox: noop, onToggleBig: noop, onClose: noop, onSend: noop, onStop: noop, onRetry: noop, onReset: noop,
  ...extra,
});
const panel = (lang: Lang, extra?: Partial<ChatPanelProps>) => renderToStaticMarkup(<ChatPanel {...props(lang, extra)} />);

describe("ChatWidget closed", () => {
  it("renders only the launcher, named for each language", () => {
    for (const lang of ["ko", "en"] as const) {
      const html = renderToStaticMarkup(<ChatWidget lang={lang} />);
      expect(html).toContain(`aria-label="${text(lang).chatOpen}"`);
      expect(html).toContain("<svg");
      expect(html).not.toContain('role="dialog"');
    }
    expect(text("ko").chatOpen).toBe("AI 도우미 열기");
    expect(text("en").chatOpen).toBe("Open the AI assistant");
  });
});

describe("loading on demand", () => {
  it("does not import the window, its messages or Markdown statically from the launcher", () => {
    const source = readFileSync(new URL("./chat-widget.tsx", import.meta.url), "utf8");
    const imports = source.split("\n").filter((line) => /^import /.test(line));
    expect(imports.join("\n")).not.toMatch(/chat-window|chat-panel|chat-message|markdown|react-markdown|lib\/chat\/client/);
    expect(source).toContain("dynamic(() => import(");
  });
});

describe("ChatPanel open", () => {
  it("is a named dialog with the notice and three example questions in each language", () => {
    for (const lang of ["ko", "en"] as const) {
      const t = text(lang);
      const html = panel(lang);
      expect(html).toContain('role="dialog"');
      expect(html).toContain(`aria-label="${t.chatName}"`);
      expect(html).toContain(t.chatSub);
      expect(html).toContain(t.chatNotice);
      for (const example of [t.chatEx1, t.chatEx2, t.chatEx3]) {
        expect(html).toContain(`>${escaped(example)}</button>`);
      }
      expect(html).toContain('aria-live="polite"');
      expect(html).not.toContain("aria-modal");
    }
    expect(text("ko").chatNotice).toBe("AI가 만든 답이라 틀릴 수 있습니다. 대화는 저장하지 않습니다.");
    expect(text("en").chatNotice).toBe("Answers are AI-generated and can be wrong. Conversations are not stored.");
  });

  it("places the window by its box and offers move, resize and enlarge controls", () => {
    const html = panel("ko");
    expect(html).toContain("--cx:100px");
    expect(html).toContain("--cw:400px");
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('class="chat-grip"');
    expect(html).toContain('role="group"');
    expect(html).toContain('tabindex="0"');
    const big = panel("ko", { big: true });
    expect(big).toContain('aria-pressed="true"');
    expect(big).not.toContain('class="chat-grip"');
  });

  it("shows the conversation: user text as is, assistant text as Markdown with site links", () => {
    const html = panel("ko", {
      messages: [
        { role: "user", content: "<b>추천</b>" },
        { role: "assistant", content: "**굵게** [세션](/ko/sessions/2026-ANT319) [밖](https://example.com/)" },
      ],
    });
    expect(html).toContain("&lt;b&gt;추천&lt;/b&gt;");
    expect(html).toContain("<strong>굵게</strong>");
    expect(html).toContain('<a href="/ko/sessions/2026-ANT319">세션</a>');
    expect(html).not.toContain("example.com");
    expect(html).not.toContain(text("ko").chatEx1);
    expect(html).toContain(text("ko").chatNew);
  });

  it("turns the send button into a stop button while an answer streams, with the tool status", () => {
    const idle = panel("en");
    expect(idle).toContain(`aria-label="${text("en").chatSend}"`);
    const busy = panel("en", { streaming: true, status: "search_sessions", messages: [{ role: "user", content: "q" }, { role: "assistant", content: "" }] });
    expect(busy).toContain(`aria-label="${text("en").chatStop}"`);
    expect(busy).not.toContain(`aria-label="${text("en").chatSend}"`);
    expect(busy).toContain(text("en").chatToolSearch);
    expect(panel("ko", { streaming: true, status: "aws_knowledge" })).toContain("AWS 문서를 찾는 중");
  });

  it("announces an error once, through the list's live region", () => {
    const html = panel("ko", { error: "failed", messages: [{ role: "user", content: "q" }] });
    expect(html).not.toContain('role="alert"');
    expect(html.match(/aria-live=/g)).toHaveLength(1);
  });

  it("opens AWS links of an answer in a new tab and no others", () => {
    const html = panel("ko", { messages: [{ role: "assistant", content: "[문서](https://docs.aws.amazon.com/a) [나쁨](https://evil.example/)" }] });
    expect(html).toContain('<a href="https://docs.aws.amazon.com/a" target="_blank" rel="noopener noreferrer">문서</a>');
    expect(html).not.toContain("evil.example");
  });

  it("shows each error in its own words with a retry button", () => {
    const codes = { rate: "chatErrRate", budget: "chatErrBudget", blocked: "chatErrBlocked", offline: "chatErrOffline", failed: "chatErrFailed", invalid: "chatErrFailed" } as const;
    for (const lang of ["ko", "en"] as const) {
      for (const [code, key] of Object.entries(codes)) {
        const html = panel(lang, { error: code as keyof typeof codes, messages: [{ role: "user", content: "q" }] });
        expect(html, `${lang} ${code}`).toContain(escaped(text(lang)[key]));
        expect(html).toContain(text(lang).chatRetry);
      }
    }
    expect(text("ko").chatErrRate).toBe("잠시 뒤에 다시 물어봐 주세요. 짧은 시간에 질문이 많았습니다.");
    expect(text("ko").chatErrFailed).toBe("답을 만들지 못했습니다. 다시 시도해 주세요.");
  });
});
