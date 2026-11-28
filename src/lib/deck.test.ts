import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({}));
vi.mock("@/lib/photos", () => ({}));
const { moveRule } = await import("./deck");

describe("moveRule", () => {
  const now = Date.parse("2026-11-28T10:00:00Z");
  it("states who moves first and how long is left", () => {
    expect(moveRule("me", "Kabir", "2026-11-29T09:30:00Z", now)).toBe("You make the first move. 24 hours left.");
    expect(moveRule("them", "Ananya", "2026-11-28T15:00:00Z", now)).toBe("Ananya makes the first move. 5 hours left.");
    expect(moveRule("them", "Ananya", "2026-11-28T10:20:00Z", now)).toBe("Ananya makes the first move. Less than an hour left.");
    expect(moveRule("either", "Sam", null, now)).toBe("Either of you can say hi first.");
    expect(moveRule("open", "Sam", null, now)).toBe("Tap to open the chat.");
  });
});
