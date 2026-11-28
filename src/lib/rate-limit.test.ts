import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ serviceClient: () => ({ rpc }) }));
const { check, checkAll, formatWait, limitMessage, secondsLeft } = await import("./rate-limit");

const SECRET = "x".repeat(40);
let logged: unknown[][];
beforeEach(() => {
  process.env.RATE_LIMIT_SECRET = SECRET;
  process.env.SUPABASE_SECRET_KEY = "sb_secret_placeholder_for_tests";
  logged = [];
  vi.spyOn(console, "error").mockImplementation((...args) => void logged.push(args));
  rpc.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe("check", () => {
  it("tells 'over the limit' apart from 'the check failed'", async () => {
    rpc.mockResolvedValueOnce({ data: true, error: null, status: 200 });
    expect(await check("k", 3, 600)).toEqual({ ok: true });

    rpc.mockResolvedValueOnce({ data: false, error: null, status: 200 });
    const limited = await check("k", 3, 600);
    expect(limited).toMatchObject({ ok: false, reason: "limited" });
    expect(limited.ok === false && limited.reason === "limited" && limited.retryAfter).toBeGreaterThan(0);

    // e.g. the function is missing, or the secret key belongs to another project
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "Could not find the function" }, status: 404 });
    expect(await check("k", 3, 600)).toEqual({ ok: false, reason: "error" });
    rpc.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await check("k", 3, 600)).toEqual({ ok: false, reason: "error" });
  });

  it("logs only the error code and status, never the key", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "permission denied for ananya@northfield.test" }, status: 401 });
    await check("otp-email:secret-hash", 3, 600);
    expect(logged).toEqual([["rate_limit_check_failed", { code: "42501", status: 401 }]]);
    expect(JSON.stringify(logged)).not.toContain("secret-hash");
  });

  it("a missing RATE_LIMIT_SECRET is a failed check, not a crash", async () => {
    delete process.env.RATE_LIMIT_SECRET;
    expect(await checkAll([["otp-email", "ananya@northfield.test", 3, 600]])).toEqual([{ ok: false, reason: "error" }]);
    expect(JSON.stringify(logged)).not.toContain("ananya");
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("limitMessage", () => {
  const say = (wait: string) => `Try again in ${wait}.`;
  it("a failed check always wins and says sign-in is unavailable", () => {
    expect(limitMessage([{ ok: false, reason: "limited", retryAfter: 60 }, { ok: false, reason: "error" }], say)).toBe(
      "Sign-in is unavailable right now. Try again shortly.",
    );
  });
  it("shows the longest wait when several limits are hit, and nothing when all pass", () => {
    expect(limitMessage([{ ok: true }, { ok: false, reason: "limited", retryAfter: 90 }, { ok: false, reason: "limited", retryAfter: 400 }], say)).toBe(
      "Try again in 7 minutes.",
    );
    expect(limitMessage([{ ok: true }, { ok: true }], say)).toBeNull();
  });
});

describe("waits", () => {
  it("counts down to the end of the epoch-aligned window", () => {
    expect(secondsLeft(600, 1_000_000_000_000)).toBe(600 - (1_000_000_000 % 600));
    expect(secondsLeft(600, 600_000)).toBe(600);
  });
  it("rounds up into words", () => {
    expect(formatWait(1)).toBe("1 second");
    expect(formatWait(45)).toBe("45 seconds");
    expect(formatWait(61)).toBe("2 minutes");
    expect(formatWait(3540)).toBe("59 minutes");
    expect(formatWait(3600)).toBe("1 hour");
    expect(formatWait(3601)).toBe("2 hours");
    expect(formatWait(86_400)).toBe("24 hours");
  });
});
