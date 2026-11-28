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

/** Messages in one match. RLS returns nothing unless the caller is in a live match. */
export async function loadMessages(matchId: string): Promise<ChatMessage[]> {
  const supabase = await userClient();
  const { data } = await supabase
    .from("messages")
    .select("id, sender, kind, mode, body, duration_ms, created_at, expires_at")
    .eq("match_id", matchId)
    .order("created_at")
    .limit(500);
  return ((data ?? []) as Row[]).map(toMessage);
}
