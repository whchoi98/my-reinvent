import { describe, expect, it } from "vitest";

import { THEME_KEY, THEME_SCRIPT, nextTheme } from "./theme";

describe("theme", () => {
  it("switches away from what is shown now", () => {
    expect(nextTheme("dark", false)).toBe("light");
    expect(nextTheme("light", true)).toBe("dark");
    expect(nextTheme(undefined, true)).toBe("light");
    expect(nextTheme(undefined, false)).toBe("dark");
  });

  it("restores the stored theme before the first paint", () => {
    expect(THEME_SCRIPT).toContain(THEME_KEY);
    expect(THEME_SCRIPT).toContain("dataset.theme");
    expect(THEME_SCRIPT).toContain("catch");
  });
});
