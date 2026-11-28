import { describe, expect, it } from "vitest";
import { ageOn, todayIst } from "./age";
import { normalizeEmail } from "./email";

describe("normalizeEmail", () => {
  it("lower-cases, trims and drops +tags", () => {
    expect(normalizeEmail("  Ananya+Dating@Northfield.TEST ")).toBe("ananya@northfield.test");
  });
  it("rejects malformed addresses", () => {
    for (const bad of ["", "no-at", "@x.test", "a@", "a@@x.test", "a@x", "a@x..test", "+tag@x.test"]) {
      expect(normalizeEmail(bad), bad).toBeNull();
    }
  });
});

describe("ageOn", () => {
  it("counts whole years and handles the birthday itself", () => {
    expect(ageOn("2008-11-28", "2026-11-28")).toBe(18);
    expect(ageOn("2008-11-29", "2026-11-28")).toBe(17);
    expect(ageOn("2000-02-29", "2026-02-28")).toBe(25);
  });
  it("rejects impossible or future dates", () => {
    expect(ageOn("2005-02-30", "2026-11-28")).toBeNull();
    expect(ageOn("2027-01-01", "2026-11-28")).toBeNull();
    expect(ageOn("nonsense", "2026-11-28")).toBeNull();
  });
});

describe("todayIst", () => {
  it("rolls over at midnight India time, not UTC", () => {
    expect(todayIst(new Date("2026-11-27T18:29:00Z"))).toBe("2026-11-27");
    expect(todayIst(new Date("2026-11-27T18:31:00Z"))).toBe("2026-11-28");
  });
});
