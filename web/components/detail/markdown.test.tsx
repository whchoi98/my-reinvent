import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Markdown } from "./markdown";

describe("Markdown", () => {
  it("renders headings, tables and code", () => {
    const html = renderToStaticMarkup(<Markdown source={"## 배경\n\n본문 `code`\n\n| 항목 | 값 |\n|---|---|\n| a | 1 |\n\n```\nline\n```"} />);
    expect(html).toContain('<div class="md">');
    expect(html).toContain("<h2>배경</h2>");
    expect(html).toContain("<table>");
    expect(html).toContain("<td>1</td>");
    expect(html).toContain("<pre><code>line");
  });

  it("does not render raw HTML", () => {
    const html = renderToStaticMarkup(<Markdown source={'<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">'} />);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
  });

  it("turns time links into buttons", () => {
    const html = renderToStaticMarkup(<Markdown source={"[09:45](#t=585)"} onSeek={() => {}} />);
    expect(html).toContain('<button type="button" class="seek" data-seek="585">09:45</button>');
  });

  it("renders links that are not time links as plain text", () => {
    for (const href of ["https://docs.aws.amazon.com/", "/ko", "javascript:alert(1)"]) {
      const html = renderToStaticMarkup(<Markdown source={`[글자](${href})`} onSeek={() => {}} />);
      expect(html, href).not.toContain("<a");
      expect(html, href).toContain("글자");
    }
    const seek = renderToStaticMarkup(<Markdown source={"[09:45](#t=585)"} onSeek={() => {}} />);
    expect(seek).toContain('data-seek="585"');
  });

  it("does not keep a javascript: link", () => {
    const html = renderToStaticMarkup(<Markdown source={"[x](javascript:alert(1))"} />);
    expect(html).not.toContain("javascript:");
  });

  it("draws an image only from the site's own image folder, lazily", () => {
    const html = renderToStaticMarkup(<Markdown source={"![구성도](/img/2025/2025-AIM331-1.png)"} />);
    expect(html).toContain('<img src="/img/2025/2025-AIM331-1.png" alt="구성도" loading="lazy" decoding="async"/>');
    for (const src of ["https://evil.example/x.png", "//evil.example/x.png", "/data/2025/index.ko.json", "/img/../data/x.json", "javascript:alert(1)"]) {
      const other = renderToStaticMarkup(<Markdown source={`앞 ![x](${src}) 뒤`} />);
      expect(other, src).not.toContain("<img");
      expect(other, src).toContain("앞");
    }
  });

  it("shows a time link as plain text when nothing can seek", () => {
    const html = renderToStaticMarkup(<Markdown source={"[09:45](#t=585)"} />);
    expect(html).not.toContain("<button");
    expect(html).toContain("09:45");
  });

  describe("insideLinks", () => {
    it("renders same-site paths as links", () => {
      const html = renderToStaticMarkup(<Markdown source={"[세션](/ko/sessions/2026-ANT319) 와 [session](/en/news)"} insideLinks />);
      expect(html).toContain('<a href="/ko/sessions/2026-ANT319">세션</a>');
      expect(html).toContain('<a href="/en/news">session</a>');
    });

    it("keeps everything else as plain text", () => {
      for (const href of [
        "https://docs.aws.amazon.com/", "//evil.example/ko/x", "/ko", "/other/ko/x", "/ko/../data/x", "/ko/x?a=1", "/ko/x#y",
        "javascript:alert(1)", "/img/a.png", "/api/chat", "ko/x", "/ko\\x", "/ko/%2e%2e/x", "/ko/a b", "data:text/html,x",
      ]) {
        const html = renderToStaticMarkup(<Markdown source={`[글자](${href})`} insideLinks />);
        expect(html, href).not.toContain("<a");
        expect(html, href).toContain("글자");
      }
    });

    it("never opens AWS links without awsLinks", () => {
      const html = renderToStaticMarkup(<Markdown source={"[문서](https://docs.aws.amazon.com/a)"} insideLinks />);
      expect(html).not.toContain("<a");
    });

    it("still turns time links into buttons", () => {
      const html = renderToStaticMarkup(<Markdown source={"[09:45](#t=585)"} onSeek={() => {}} insideLinks />);
      expect(html).toContain('data-seek="585"');
    });

    it("changes nothing for callers that do not pass it", () => {
      const html = renderToStaticMarkup(<Markdown source={"[세션](/ko/sessions/2026-ANT319)"} />);
      expect(html).not.toContain("<a");
      expect(html).toContain("세션");
    });
  });

  describe("awsLinks", () => {
    it("opens the two AWS hosts in a new tab", () => {
      const html = renderToStaticMarkup(<Markdown source={"[공지](https://aws.amazon.com/about-aws/whats-new/x/) [문서](https://docs.aws.amazon.com/a)"} awsLinks />);
      expect(html).toContain('<a href="https://aws.amazon.com/about-aws/whats-new/x/" target="_blank" rel="noopener noreferrer">공지</a>');
      expect(html).toContain('<a href="https://docs.aws.amazon.com/a" target="_blank" rel="noopener noreferrer">문서</a>');
    });

    it("keeps every other link as plain text", () => {
      for (const href of ["http://aws.amazon.com/a", "https://aws.amazon.com.evil.com/", "https://aws.amazon.com@evil.com/", "https://aws.amazon.com:444/", "javascript:alert(1)", "/ko/sessions/x"]) {
        const html = renderToStaticMarkup(<Markdown source={`[글자](${href})`} awsLinks />);
        expect(html, href).not.toContain("<a");
        expect(html, href).toContain("글자");
      }
    });

    it("does not make session links when only awsLinks is on, and works together with insideLinks", () => {
      const html = renderToStaticMarkup(<Markdown source={"[세션](/ko/sessions/x) [문서](https://docs.aws.amazon.com/a)"} insideLinks awsLinks />);
      expect(html).toContain('<a href="/ko/sessions/x">세션</a>');
      expect(html).toContain('target="_blank"');
    });
  });
});
