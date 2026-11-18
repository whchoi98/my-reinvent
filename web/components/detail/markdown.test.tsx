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

  it("opens outside links in a new tab and turns time links into buttons", () => {
    const html = renderToStaticMarkup(<Markdown source={"[문서](https://docs.aws.amazon.com/) [09:45](#t=585) [안쪽](/ko)"} onSeek={() => {}} />);
    expect(html).toContain('<a href="https://docs.aws.amazon.com/" target="_blank" rel="noopener noreferrer">문서</a>');
    expect(html).toContain('<button type="button" class="seek" data-seek="585">09:45</button>');
    expect(html).toContain('<a href="/ko">안쪽</a>');
  });

  it("does not keep a javascript: link", () => {
    const html = renderToStaticMarkup(<Markdown source={"[x](javascript:alert(1))"} />);
    expect(html).not.toContain("javascript:");
  });

  it("opens protocol-relative links in a new tab", () => {
    const html = renderToStaticMarkup(<Markdown source={"[y](//example.com/a)"} />);
    expect(html).toContain('target="_blank" rel="noopener noreferrer"');
  });

  it("shows a time link as plain text when nothing can seek", () => {
    const html = renderToStaticMarkup(<Markdown source={"[09:45](#t=585)"} />);
    expect(html).not.toContain("<button");
    expect(html).toContain("09:45");
  });
});
