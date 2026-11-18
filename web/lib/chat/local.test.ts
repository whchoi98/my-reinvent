import { describe, expect, it } from "vitest";

import { bigBox, clampBox, defaultBox, parseBox, parseMessages, resizeBox } from "./local";

const inside = (box: { x: number; y: number; w: number; h: number }, view: { w: number; h: number }) =>
  box.x >= 0 && box.y >= 0 && box.x + box.w <= view.w && box.y + box.h <= view.h;

describe("parseMessages zero-width text", () => {
  it("drops stored messages that are only zero-width characters", () => {
    expect(parseMessages(JSON.stringify([{ role: "user", content: "\u200b \u200c" }, { role: "user", content: "a" }]))).toEqual([{ role: "user", content: "a" }]);
  });
});

describe("window geometry", () => {
  const view = { w: 1280, h: 800 };

  it("puts the default window at the bottom right", () => {
    expect(defaultBox(view)).toEqual({ w: 400, h: 560, x: 864, y: 224 });
  });

  it("fits the default and enlarged windows to a small screen", () => {
    const small = { w: 360, h: 500 };
    expect(inside(defaultBox(small), small)).toBe(true);
    expect(inside(bigBox(small), small)).toBe(true);
  });

  it("centers the enlarged window, at most 880 wide and 86% high", () => {
    expect(bigBox(view)).toEqual({ w: 880, h: 688, x: 200, y: 56 });
  });

  it("keeps a moved window inside the viewport", () => {
    for (const [x, y] of [[-50, -50], [5000, 5000], [1000, 700]]) {
      expect(inside(clampBox({ x, y, w: 400, h: 560 }, view), view)).toBe(true);
    }
    expect(clampBox({ x: -50, y: 9999, w: 400, h: 560 }, view)).toMatchObject({ x: 0, y: 240 });
  });

  it("keeps a resized window between the minimum and the viewport edge", () => {
    const start = { x: 864, y: 224, w: 400, h: 560 };
    expect(resizeBox(start, 500, 500, view)).toEqual({ x: 864, y: 224, w: 416, h: 576 });
    expect(resizeBox(start, -900, -900, view)).toEqual({ x: 864, y: 224, w: 320, h: 360 });
  });

  it("pulls a stored window back after the browser window shrank", () => {
    const shrunk = { w: 700, h: 500 };
    expect(inside(clampBox({ x: 864, y: 224, w: 400, h: 560 }, shrunk), shrunk)).toBe(true);
  });
});

describe("stored values", () => {
  it("reads a stored box and refuses anything else", () => {
    expect(parseBox('{"x":1,"y":2,"w":400,"h":560,"big":true}')).toEqual({ x: 1, y: 2, w: 400, h: 560, big: true });
    for (const raw of [null, "", "{", "[]", '{"x":"1","y":2,"w":3,"h":4}', '{"x":1,"y":2,"w":null,"h":4}']) {
      expect(parseBox(raw), String(raw)).toBeNull();
    }
  });

  it("reads stored messages: valid ones only, the latest 30", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}`, extra: 1 }));
    const out = parseMessages(JSON.stringify([...many, { role: "system", content: "x" }, { role: "user", content: "" }, 7, null]));
    expect(out).toHaveLength(30);
    expect(out[29]).toEqual({ role: "assistant", content: "m39" });
    expect(parseMessages("{")).toEqual([]);
    expect(parseMessages('{"a":1}')).toEqual([]);
  });
});
