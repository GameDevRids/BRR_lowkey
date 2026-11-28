import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { publicEnv, serverEnv } from "@/lib/env";

/** Supabase client acting as the signed-in user. RLS applies. New per request. */
export async function userClient() {
  // Read cookies first: it marks the page as per-request, so it is never prerendered.
  const store = await cookies();
  const env = publicEnv();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) store.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // src/proxy.ts refreshes the session, so this is safe to skip.
        }
      },
    },
  });
}

/**
 * Service-role client. Bypasses RLS, so only use it for the few server-only
 * functions granted to service_role (rate limits, signup checks).
 */
export function serviceClient() {
  const env = publicEnv();
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, serverEnv().SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
