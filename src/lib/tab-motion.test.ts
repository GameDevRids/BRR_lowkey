import { describe, expect, it } from "vitest";
import { nearestTab, settled, snapTab, springStep, stretchFor, swipeAxis } from "./tab-motion";

describe("springStep", () => {
  it("glides to the target, overshoots a little and settles", () => {
    let s = { x: 0, v: 0 };
    let max = 0;
    let t = 0;
    while (!settled(s, 2) && t < 3000) {
      s = springStep(s, 2, 16);
      max = Math.max(max, s.x);
      t += 16;
    }
    expect(settled(s, 2)).toBe(true);
    expect(t).toBeLessThan(1500); // settles within about a second
    expect(max).toBeGreaterThan(2); // a soft overshoot
    expect(max).toBeLessThan(2.25); // but not a wobble
  });

  it("stays stable on a slow frame", () => {
    const s = springStep({ x: 0, v: 0 }, 3, 120);
    expect(Number.isFinite(s.x)).toBe(true);
    expect(s.x).toBeLessThan(3.5);
  });
});

describe("snapTab", () => {
  const W = 375;
  it("moves one tab by distance or a quick flick, else springs back", () => {
    expect(snapTab(1, -150, 0, W, 4)).toBe(2); // dragged a third left: next tab
    expect(snapTab(1, 150, 0, W, 4)).toBe(0); // right: previous tab
    expect(snapTab(1, -40, -0.8, W, 4)).toBe(2); // short quick flick
    expect(snapTab(1, -40, -0.1, W, 4)).toBe(1); // short slow drag: cancelled
    expect(snapTab(1, -40, 0.8, W, 4)).toBe(1); // flicked back against the drag: cancelled
    expect(snapTab(1, -900, -3, W, 4)).toBe(2); // never skips a tab
  });
  it("stops at the ends", () => {
    expect(snapTab(0, 200, 1, W, 4)).toBe(0);
    expect(snapTab(3, -200, -1, W, 4)).toBe(3);
  });
});

describe("gesture helpers", () => {
  it("decides the axis once the finger has moved, vertical winning ties", () => {
    expect(swipeAxis(4, 3)).toBeNull();
    expect(swipeAxis(30, 5)).toBe("x");
    expect(swipeAxis(12, 12)).toBe("y");
    expect(swipeAxis(3, 40)).toBe("y");
  });
  it("stretches with speed, within limits, and finds the nearest tab", () => {
    expect(stretchFor(0)).toBe(1);
    expect(stretchFor(0.002)).toBeGreaterThan(1);
    expect(stretchFor(1)).toBe(1.35);
    expect(nearestTab(1.6, 4)).toBe(2);
    expect(nearestTab(-0.4, 4)).toBe(0);
    expect(nearestTab(5, 4)).toBe(3);
  });
});
