import { describe, expect, it } from "vitest";

import { session, slot } from "./fixtures";
import { EMPTY_PREFS, hasPrefs, rank, scoreSession } from "./recommend";

describe("recommend", () => {
  const workshop = session("AIM401", { type: "workshop", level: 400, roles: ["devops-engineer"], interests: ["agentic-ai", "kubernetes"],
    topics: ["containers"], industries: ["financial-services"], times: [slot("2026-12-01", "10:00", "12:00")] });

  it("adds a weight for each match and says why", () => {
    const prefs = { position: "practitioner" as const, role: "devops-engineer", industry: "financial-services",
      topics: ["containers"], interests: ["agentic-ai", "kubernetes", "cost-optimization"] };
    expect(scoreSession(workshop, prefs)).toEqual({ score: 2 + 1 + 3 + 3 + 2 + 4, why: [
      { kind: "level", values: ["400"] }, { kind: "type", values: ["workshop"] }, { kind: "role", values: ["devops-engineer"] },
      { kind: "industry", values: ["financial-services"] }, { kind: "topic", values: ["containers"] },
      { kind: "interest", values: ["agentic-ai", "kubernetes"] },
    ] });
  });

  it("scores nothing without preferences", () => {
    expect(hasPrefs(EMPTY_PREFS)).toBe(false);
    expect(scoreSession(workshop, EMPTY_PREFS)).toEqual({ score: 0, why: [] });
    expect(rank([workshop], EMPTY_PREFS)).toEqual([]);
  });

  it("ranks by score, then by time, then by key", () => {
    const early = session("B", { interests: ["agentic-ai"], times: [slot("2026-11-30", "09:00", "10:00")] });
    const late = session("A", { interests: ["agentic-ai"], times: [slot("2026-12-02", "09:00", "10:00")] });
    const prefs = { ...EMPTY_PREFS, interests: ["agentic-ai", "kubernetes"] };
    expect(rank([late, workshop, early], prefs).map((r) => r.session.key)).toEqual(["2026-AIM401", "2026-B", "2026-A"]);
  });
});
