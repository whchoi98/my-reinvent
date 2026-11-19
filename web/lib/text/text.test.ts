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

  it("labels the refresh time in both languages", () => {
    expect(ko.updatedAt).toBe("자료 갱신");
    expect(en.updatedAt).toBe("Data updated");
  });

  it("reads correctly for one in English", () => {
    expect(en.qNew("1")).toBe("1 new launch");
    expect(en.qNew("12")).toBe("12 new launches");
    expect(en.pickCount("1")).toBe("Top matches out of 1 session that fits.");
    expect(en.pickCount("1,200")).toBe("Top matches out of 1,200 sessions that fit.");
    expect(en.newsSub("Nov 1", "1")).toBe("1 announcement since Nov 1");
    expect(en.newsSub("Jan 1", "2,306")).toBe("2,306 announcements since Jan 1");
    expect(en.newsLead("Nov 1, 2026", "1")).toBe("1 announcement since Nov 1, 2026");
    expect(en.newsLead("Nov 1, 2026", "512")).toBe("512 announcements since Nov 1, 2026");
    expect(en.listCount("1", "1")).toBe("1 of 1 session");
    expect(en.listCount("60", "1,975")).toBe("60 of 1,975 sessions");
    expect(en.dBefore(1)).toBe("1 day to go");
  });

  it("names the event's Sunday from the data", () => {
    expect(ko.weekNote("11월 29일", "17")).toBe("시각은 라스베이거스 현지 시각입니다. 일요일(11월 29일)에는 사전 세션 17개가 있습니다.");
    expect(en.weekNote("Nov 29", "17")).toBe("Times are local to Las Vegas. Sunday, Nov 29 has 17 pre-event sessions.");
  });

  it("keeps the titles the deployment check looks for", () => {
    expect(ko.title).toBe("re:Invent 세션 안내");
    expect(en.title).toBe("re:Invent Session Guide");
  });
});
