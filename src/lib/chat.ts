import "server-only";
import { userClient } from "@/lib/supabase/server";

export type ChatMessage = {
  id: string;
  sender: string;
  kind: "text" | "voice";
  mode: "24h" | "once";
  body: string | null;
  durationMs: number | null;
  createdAt: string;
  expiresAt: string;
};

type Row = {
  id: string;
  sender: string;
  kind: "text" | "voice";
  mode: "24h" | "once";
  body: string | null;
  duration_ms: number | null;
  created_at: string;
  expires_at: string;
};

export const toMessage = (r: Row): ChatMessage => ({
  id: r.id,
  sender: r.sender,
  kind: r.kind,
  mode: r.mode,
  body: r.body,
  durationMs: r.duration_ms,
  createdAt: r.created_at,
  expiresAt: r.expires_at,
});

/**
 * The newest 500 messages in one match, oldest first. RLS returns nothing
 * unless the caller is in a live match. Null when the query failed, so callers
 * can keep what they already show.
 */
export async function loadMessages(matchId: string): Promise<ChatMessage[] | null> {
  const supabase = await userClient();
  const { data, error } = await supabase
    .from("messages")
    .select("id, sender, kind, mode, body, duration_ms, created_at, expires_at")
    .eq("match_id", matchId)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error || !data) return null;
  return (data as Row[]).map(toMessage).reverse();
}
