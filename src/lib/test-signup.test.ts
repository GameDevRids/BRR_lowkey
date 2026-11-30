import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  serviceClient: () => {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is missing");
  },
}));
const { testSignupUntil } = await import("./test-signup");

describe("testSignupUntil", () => {
  it("is off, not a crash, when Supabase isn't configured (the root layout calls it on every page)", async () => {
    await expect(testSignupUntil()).resolves.toBeNull();
  });
});
