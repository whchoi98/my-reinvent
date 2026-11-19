import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SiteFooter } from "./site-footer";
import { DataStatus, UpdatedNote } from "./data-status";

vi.mock("@/lib/data", () => ({
  useLoad: () => ({ state: { status: "ready", data: { updatedAt: "2026-11-19T00:05:41+00:00", steps: {} } }, retry: () => {} }),
}));

describe("UpdatedNote", () => {
  it("writes the label and the time inside a time element", () => {
    const html = renderToStaticMarkup(<UpdatedNote lang="ko" updatedAt="2026-11-19T00:05:41+00:00" />);
    expect(html).toMatch(/^<p class="foot-updated">자료 갱신 <time dateTime="2026-11-19T00:05:41\+00:00">\d{1,2}월 \d{1,2}일 \d{2}:\d{2}<\/time><\/p>$/);
    const en = renderToStaticMarkup(<UpdatedNote lang="en" updatedAt="2026-11-19T00:05:41+00:00" />);
    expect(en).toMatch(/Data updated <time dateTime="[^"]+">[A-Z][a-z]{2} \d{1,2}, \d{2}:\d{2}<\/time>/);
  });

  it("shows nothing for a missing or invalid date", () => {
    expect(renderToStaticMarkup(<UpdatedNote lang="ko" updatedAt="soon" />)).toBe("");
    expect(renderToStaticMarkup(<UpdatedNote lang="ko" updatedAt={undefined} />)).toBe("");
    expect(renderToStaticMarkup(<UpdatedNote lang="en" updatedAt={42} />)).toBe("");
  });
});

describe("DataStatus", () => {
  it("renders nothing on the server even when the file is loaded, so the time never differs between server and browser", () => {
    expect(renderToStaticMarkup(<DataStatus lang="ko" />)).toBe("");
  });

  it("keeps the footer text and links without the time on the server", () => {
    const html = renderToStaticMarkup(<SiteFooter lang="en" />);
    expect(html).toContain("unofficial guide");
    expect(html).not.toContain("<time");
    expect(html).not.toContain("Data updated");
  });
});
