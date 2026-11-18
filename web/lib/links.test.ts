import { describe, expect, it } from "vitest";

import { listHref } from "./links";

describe("listHref", () => {
  it("leads to the plain list without filters", () => {
    expect(listHref("ko", 2026)).toBe("/ko/2026/sessions");
  });

  it("writes one facet", () => {
    expect(listHref("ko", 2026, { facets: { topic: ["compute"] } })).toBe("/ko/2026/sessions?topic=compute");
  });

  it("writes facets before the flags and the sort", () => {
    expect(listHref("ko", 2026, { facets: { level: ["300"] }, newOnly: true, sort: "match" })).toBe("/ko/2026/sessions?level=300&new=1&sort=match");
  });
});
