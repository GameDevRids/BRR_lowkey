"use client";

import { createBrowserClient } from "@supabase/ssr";

let client: ReturnType<typeof createBrowserClient> | null = null;

/**
 * Browser client, used only for Realtime subscriptions. It acts as the
 * signed-in user, so RLS decides which message inserts it receives.
 * Nothing it receives is written to localStorage, IndexedDB or a cache.
 */
export function browserClient() {
  if (!client) {
    client = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
  }
  return client;
}
