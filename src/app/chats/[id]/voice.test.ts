import { describe, expect, it } from "vitest";
import { barHeights } from "./voice";

describe("barHeights", () => {
  it("is stable per message, varies between messages and stays in range", () => {
    const a = barHeights("msg-a");
    expect(a).toEqual(barHeights("msg-a"));
    expect(a).not.toEqual(barHeights("msg-b"));
    expect(a).toHaveLength(28);
    const all = [...a, ...barHeights("x", 60)];
    expect(Math.min(...all)).toBeGreaterThanOrEqual(0.25);
    expect(Math.max(...all)).toBeLessThanOrEqual(1);
  });
});
