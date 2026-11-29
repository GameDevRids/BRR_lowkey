import "server-only";
import { serviceClient } from "@/lib/supabase/server";

/** When testing mode (email + password sign-up) ends, or null when it's off. Fails closed. */
export async function testSignupUntil(): Promise<string | null> {
  // The RPC kept its 0008 name; it reads private.settings.test_signup_until.
  const { data, error } = await serviceClient().rpc("open_signup_until");
  return error || typeof data !== "string" ? null : data;
}
