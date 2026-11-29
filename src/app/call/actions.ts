"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { loadMatches } from "@/lib/deck";
import { callToken, closeRoom, liveKitConfig } from "@/lib/livekit";
import { userClient } from "@/lib/supabase/server";

export type CallJoin =
  | { ok: true; callId: string; role: "caller" | "callee"; url: string; token: string; name: string; photo: string | null }
  | { ok: false; error: string };

const ERRORS: Record<string, string> = {
  not_member: "Your account can't make calls right now.",
  no_match: "This call isn't available.",
  expired: "This match has expired.",
  blocked: "This call isn't available.",
  not_started: "You can call once you've both started chatting.",
  rate_limited: "Too many calls. Try again later.",
  gone: "This call has ended.",
};

const id = z.uuid();

async function session() {
  const supabase = await userClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/join");
  return supabase;
}

async function myNickname(supabase: Awaited<ReturnType<typeof userClient>>) {
  const { data } = await supabase.from("profiles").select("nickname").maybeSingle<{ nickname: string }>();
  return data?.nickname ?? "lowkey";
}

/** Start (or join an already-ringing) call in a match. */
export async function startCall(matchId: string): Promise<CallJoin> {
  const m = id.safeParse(matchId);
  if (!m.success) return { ok: false, error: ERRORS.no_match };
  const cfg = liveKitConfig();
  if (!cfg) return { ok: false, error: "Voice calls aren't set up yet." };
  const supabase = await session();
  const { data } = await supabase.rpc("start_call", { p_match: m.data });
  const r = data as { result: string; call_id?: string; role?: "caller" | "callee" } | null;
  if (!r || r.result !== "ok" || !r.call_id || !r.role) return { ok: false, error: ERRORS[r?.result ?? ""] ?? "Couldn't start the call." };
  const other = (await loadMatches()).find((x) => x.matchId === m.data);
  return {
    ok: true,
    callId: r.call_id,
    role: r.role,
    url: cfg.url,
    token: await callToken(cfg, r.call_id, r.role, await myNickname(supabase)),
    name: other?.nickname ?? "your match",
    photo: other?.photo ?? null,
  };
}

/** Answer an incoming call (or rejoin an active one). */
export async function answerCall(callId: string): Promise<CallJoin> {
  const c = id.safeParse(callId);
  if (!c.success) return { ok: false, error: ERRORS.gone };
  const cfg = liveKitConfig();
  if (!cfg) return { ok: false, error: "Voice calls aren't set up yet." };
  const supabase = await session();
  const { data } = await supabase.rpc("answer_call", { p_call: c.data });
  const r = data as { result: string; match_id?: string } | null;
  if (!r || r.result !== "ok" || !r.match_id) return { ok: false, error: ERRORS[r?.result ?? ""] ?? ERRORS.gone };
  const other = (await loadMatches()).find((x) => x.matchId === r.match_id);
  return {
    ok: true,
    callId: c.data,
    role: "callee",
    url: cfg.url,
    token: await callToken(cfg, c.data, "callee", await myNickname(supabase)),
    name: other?.nickname ?? "your match",
    photo: other?.photo ?? null,
  };
}

/** Who is calling, for the incoming-call sheet. Only works for calls I'm in. */
export async function incomingCaller(callId: string): Promise<{ name: string; photo: string | null } | null> {
  const c = id.safeParse(callId);
  if (!c.success) return null;
  const supabase = await session();
  const { data } = await supabase.from("calls").select("match_id, status").eq("id", c.data).maybeSingle<{ match_id: string; status: string }>();
  if (!data || data.status !== "ringing") return null;
  const other = (await loadMatches()).find((x) => x.matchId === data.match_id);
  return other ? { name: other.nickname, photo: other.photo } : null;
}

/** Hang up, decline or cancel. Closes the room so the other person is cut off too. */
export async function endCall(callId: string): Promise<void> {
  const c = id.safeParse(callId);
  if (!c.success) return;
  const supabase = await session();
  // end_call returns null unless the caller is in this call: only they may close its room.
  const { data: status } = await supabase.rpc("end_call", { p_call: c.data });
  if (status === null) return;
  const cfg = liveKitConfig();
  if (cfg) await closeRoom(cfg, c.data);
}
