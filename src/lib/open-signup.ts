import "server-only";
import { serviceClient } from "@/lib/supabase/server";

/** When testing mode (open signup) ends, or null when it's off. Fails closed. */
export async function openSignupUntil(): Promise<string | null> {
  const { data, error } = await serviceClient().rpc("open_signup_until");
  return error || typeof data !== "string" ? null : data;
}
