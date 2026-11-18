import { describe, expect, it } from "vitest";

import { en } from "./en";
import { ko } from "./ko";

describe("text", () => {
  it("has the same keys and kinds in both languages", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ko).sort());
    for (const key of Object.keys(ko) as (keyof typeof ko)[]) {
      expect(typeof en[key], key).toBe(typeof ko[key]);
    }
  });

  it("keeps the titles the deployment check looks for", () => {
    expect(ko.title).toBe("re:Invent 세션 안내");
    expect(en.title).toBe("re:Invent Session Guide");
  });
});
