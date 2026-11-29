import { describe, expect, it } from "vitest";
import { mergeCards } from "./merge";

const c = (id: string) => ({ id });

describe("mergeCards", () => {
  it("never brings back someone already swiped, even from a late response", () => {
    // B was swiped while the refill was in flight; the server still returned B.
    expect(mergeCards([c("C")], [c("B"), c("D")], new Set(["A", "B"]), false)).toEqual([c("C"), c("D")]);
  });

  it("drops swiped cards still held on screen and avoids duplicates", () => {
    expect(mergeCards([c("A"), c("C")], [c("C"), c("D"), c("D")], new Set(["A"]), false)).toEqual([c("C"), c("D")]);
  });

  it("replace starts from the fresh cards only", () => {
    expect(mergeCards([c("C")], [c("E"), c("A")], new Set(["A"]), true)).toEqual([c("E")]);
  });
});
