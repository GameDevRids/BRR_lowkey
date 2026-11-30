import { describe, expect, it } from "vitest";
import { dayLabel, sameGroup } from "./group";

describe("chat grouping", () => {
  const at = (sender: string, iso: string) => ({ sender, createdAt: iso });
  it("groups one person's messages minutes apart on the same India day", () => {
    expect(sameGroup(at("a", "2026-12-01T10:00:00Z"), at("a", "2026-12-01T10:04:00Z"))).toBe(true);
    expect(sameGroup(at("a", "2026-12-01T10:00:00Z"), at("b", "2026-12-01T10:01:00Z"))).toBe(false);
    expect(sameGroup(at("a", "2026-12-01T10:00:00Z"), at("a", "2026-12-01T10:06:00Z"))).toBe(false);
    // 18:29 and 18:31 UTC straddle midnight in India (23:59 and 00:01 IST).
    expect(sameGroup(at("a", "2026-12-01T18:29:00Z"), at("a", "2026-12-01T18:31:00Z"))).toBe(false);
    expect(sameGroup(undefined, at("a", "2026-12-01T10:00:00Z"))).toBe(false);
  });
  it("labels days in India time", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    expect(dayLabel("2026-12-01T01:00:00Z", now)).toBe("Today");
    expect(dayLabel("2026-11-30T20:00:00Z", now)).toBe("Today"); // 1:30 am IST on the 1st
    expect(dayLabel("2026-11-30T10:00:00Z", now)).toBe("Yesterday");
    expect(dayLabel("2026-11-28T10:00:00Z", now)).toBe("28 Nov");
  });
});
