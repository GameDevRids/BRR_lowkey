import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { serverEnv } from "@/lib/env";
import { serviceClient } from "@/lib/supabase/server";

/** Keyed hash so rate-limit rows never hold a raw email or IP address. */
export function limitKey(kind: string, value: string): string {
  const h = createHmac("sha256", serverEnv().RATE_LIMIT_SECRET).update(value).digest("hex").slice(0, 40);
  return `${kind}:${h}`;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

/**
 * ok: allowed. limited: over the limit, with seconds until the window resets.
 * error: the check itself failed (database unreachable, missing function, wrong
 * key). Callers must refuse in both failure cases; they differ only in what the
 * person is told.
 */
export type Limit = { ok: true } | { ok: false; reason: "limited"; retryAfter: number } | { ok: false; reason: "error" };

/** Seconds until a fixed window of this length resets (windows are aligned to the epoch, as in rate_limit_hit). */
export const secondsLeft = (windowSeconds: number, nowMs = Date.now()) =>
  windowSeconds - (Math.floor(nowMs / 1000) % windowSeconds);

export async function check(key: string, max: number, windowSeconds: number): Promise<Limit> {
  try {
    const { data, error, status } = await serviceClient().rpc("rate_limit_hit", {
      p_key: key,
      p_max: max,
      p_window_seconds: windowSeconds,
    });
    if (error || typeof data !== "boolean") {
      // The error code and HTTP status only: never the key, email or IP.
      console.error("rate_limit_check_failed", { code: error?.code ?? "no_code", status });
      return { ok: false, reason: "error" };
    }
    return data ? { ok: true } : { ok: false, reason: "limited", retryAfter: secondsLeft(windowSeconds) };
  } catch (e) {
    // e.g. missing environment variables. The error's name only: its message may describe the setup.
    console.error("rate_limit_check_failed", { code: e instanceof Error ? e.name : "unknown" });
    return { ok: false, reason: "error" };
  }
}

/** Several limits at once: [kind, raw value to hash, max, window seconds]. A bad setup (e.g. no RATE_LIMIT_SECRET) is an error, not a crash. */
export async function checkAll(rules: [kind: string, value: string, max: number, windowSeconds: number][]): Promise<Limit[]> {
  let keys: string[];
  try {
    keys = rules.map(([kind, value]) => limitKey(kind, value));
  } catch (e) {
    console.error("rate_limit_check_failed", { code: e instanceof Error ? e.name : "unknown" });
    return [{ ok: false, reason: "error" }];
  }
  return Promise.all(rules.map(([, , max, windowSeconds], i) => check(keys[i], max, windowSeconds)));
}

/** True if allowed. Fails closed: a failed check counts as over the limit. */
export async function hit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  return (await check(key, max, windowSeconds)).ok;
}

/** Combines several checks into an error message for the person, or null when all passed. */
export function limitMessage(results: Limit[], limited: (wait: string) => string): string | null {
  if (results.some((r) => !r.ok && r.reason === "error")) return "Sign-in is unavailable right now. Try again shortly.";
  // Every limit must clear, so the longest wait is the real one.
  const wait = Math.max(0, ...results.map((r) => (!r.ok && r.reason === "limited" ? r.retryAfter : 0)));
  return wait > 0 ? limited(formatWait(wait)) : null;
}

/** "45 seconds", "7 minutes", "3 hours" (rounded up, so it's never too short). */
export function formatWait(seconds: number): string {
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (seconds < 60) return plural(Math.max(1, Math.ceil(seconds)), "second");
  const minutes = Math.ceil(seconds / 60);
  return minutes < 60 ? plural(minutes, "minute") : plural(Math.ceil(seconds / 3600), "hour");
}
