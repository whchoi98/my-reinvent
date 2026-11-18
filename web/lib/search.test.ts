import { describe, expect, it } from "vitest";

import { MAX_QUERY, cutText } from "./search";

describe("cutText", () => {
  it("cuts between code points", () => {
    expect(cutText("ab😀cd", 3)).toBe("ab😀");
    expect(cutText("가나다", 5)).toBe("가나다");
    expect([...cutText("😀".repeat(MAX_QUERY + 5), MAX_QUERY)]).toHaveLength(MAX_QUERY);
  });
});
