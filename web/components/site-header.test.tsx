import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SiteHeader } from "./site-header";

let pathname = "/ko";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("./theme-toggle", () => ({ ThemeToggle: () => null }));

describe("SiteHeader map entry", () => {
  beforeEach(() => { pathname = "/ko"; });

  it("shows the map after What's New in 2026, in Korean and English", () => {
    const ko = renderToStaticMarkup(<SiteHeader lang="ko" />);
    expect(ko).toContain('href="/ko/2026/map"');
    expect(ko).toContain(">지도<");
    expect(ko.indexOf("What&#x27;s New")).toBeLessThan(ko.indexOf(">지도<"));
    pathname = "/en/2026/agenda";
    const en = renderToStaticMarkup(<SiteHeader lang="en" />);
    expect(en).toContain('href="/en/2026/map"');
    expect(en).toContain(">Map<");
  });

  it("marks the map as the current page", () => {
    pathname = "/ko/2026/map";
    expect(renderToStaticMarkup(<SiteHeader lang="ko" />)).toMatch(/href="\/ko\/2026\/map"[^>]*aria-current="page"/);
  });

  it("hides the map in 2025", () => {
    pathname = "/ko/2025";
    const html = renderToStaticMarkup(<SiteHeader lang="ko" />);
    expect(html).not.toContain("/map");
    expect(html).not.toContain(">지도<");
  });
});
