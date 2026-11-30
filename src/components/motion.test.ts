import { describe, expect, it } from "vitest";
import { isWeakDevice } from "./device-class";
import { dragCloses } from "./sheet";

describe("sheet drag", () => {
  it("closes on a long drag or a quick flick, springs back otherwise", () => {
    expect(dragCloses(160, 400)).toBe(true); // dragged far
    expect(dragCloses(40, 30)).toBe(true); // quick flick
    expect(dragCloses(40, 400)).toBe(false); // short, slow: spring back
    expect(dragCloses(20, 5)).toBe(false); // a tap-sized wobble
    expect(dragCloses(-80, 100)).toBe(false); // dragged up
  });
});

describe("weak device check (solid glass instead of blur)", () => {
  it("flags little memory, few cores or data saver; unknown counts as capable", () => {
    expect(isWeakDevice({})).toBe(false);
    expect(isWeakDevice({ deviceMemory: 8, hardwareConcurrency: 8 })).toBe(false);
    expect(isWeakDevice({ deviceMemory: 2 })).toBe(true);
    expect(isWeakDevice({ hardwareConcurrency: 4 })).toBe(true);
    expect(isWeakDevice({ connection: { saveData: true } })).toBe(true);
  });
});
