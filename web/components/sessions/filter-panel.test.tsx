import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { emptyFilters } from "@/lib/filters";
import { session, slot } from "@/lib/fixtures";
import { text } from "@/lib/text";
import type { IndexFile } from "@/lib/types";

import { FilterPanel } from "./filter-panel";

const services = Array.from({ length: 13 }, (_, i) => ({ id: `svc-${i}`, label: `Service ${i}` }));
const index: IndexFile = {
  year: 2026, lang: "ko", generatedAt: "2026-11-18T00:00:00+00:00",
  facets: {
    topic: [{ id: "ai", label: "인공 지능" }, { id: "compute", label: "컴퓨팅" }], service: services, role: [], industry: [], interest: [],
    type: [{ id: "workshop", label: "워크숍" }], venue: [], level: [{ id: 300, label: "300 – 고급" }, { id: 500, label: "500 – 최상급" }],
    day: [{ id: "2026-12-01", label: "12월 1일 (화)" }],
  },
  sessions: [
    session("A1", { topics: ["ai"], level: 500, services: ["svc-12"], newLaunch: true, times: [slot("2026-12-01", "10:00", "11:00")] }),
    session("A2", { topics: ["ai"], level: 300, services: ["svc-12", "svc-3"], times: [slot("2026-12-01", "12:00", "13:00")] }),
  ],
};

const draw = (filters = emptyFilters()) =>
  renderToStaticMarkup(<FilterPanel index={index} filters={filters} pins={new Set()} t={text("ko")} onChange={() => {}} />);

describe("FilterPanel", () => {
  it("opens day, topic and level, leaves facets without options out and counts open groups only", () => {
    const html = draw();
    expect(html).toMatch(/^<aside class="panel filters" aria-label="필터">/);
    expect(html).toContain("신규 출시만");
    expect(html).toContain("담은 세션만");
    expect([...html.matchAll(/<details( open="")?><summary><span id="[^"]+">([^<]+)<\/span>/g)].map((match) => `${match[2]}${match[1] ? "*" : ""}`))
      .toEqual(["날짜*", "주제*", "수준*", "유형", "서비스"]);
    expect(html).toContain("<span>500 – 최상급</span> <span class=\"n\">1</span>");
    expect(html).toContain('<label class="zero"><input type="checkbox"/> <span>컴퓨팅</span> <span class="n">0</span>');
    expect(html).not.toContain("워크숍");
    expect(html).not.toContain("ffind");
  });

  it("opens a group with a chosen value, shows how many are chosen and lists a long facet by count with a name search", () => {
    const filters = emptyFilters();
    filters.facets.service = ["svc-3"];
    const html = draw(filters);
    expect(html).toContain('<span class="n"><span aria-hidden="true">1</span><span class="sr">1개 고름</span></span>');
    expect(html).toContain('class="ffind" type="search" autoComplete="off" placeholder="이름으로 찾기" aria-label="이름으로 찾기"');
    const order = [...html.matchAll(/<span>(Service \d+)<\/span>/g)].map((match) => match[1]);
    expect(order.slice(0, 3)).toEqual(["Service 12", "Service 3", "Service 0"]);
    expect(html).toContain('<input type="checkbox" checked=""/> <span>Service 3</span>');
  });
});
