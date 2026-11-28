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

/** True if allowed. Fails closed: a database error counts as over the limit. */
export async function hit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const { data, error } = await serviceClient().rpc("rate_limit_hit", {
    p_key: key,
    p_max: max,
    p_window_seconds: windowSeconds,
  });
  if (error) return false;
  return data === true;
}
