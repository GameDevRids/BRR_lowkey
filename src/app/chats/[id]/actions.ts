"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { MAX_VOICE_BYTES, MAX_VOICE_MS, sniffAudio } from "@/lib/audio";
import { loadMessages, type ChatMessage } from "@/lib/chat";
import { VOICE_BUCKET, signVoicePath } from "@/lib/photos";
import { hit, limitKey } from "@/lib/rate-limit";
import { serviceClient, userClient } from "@/lib/supabase/server";

async function requireUserId(): Promise<string> {
  const supabase = await userClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (!sub) redirect("/join");
  return sub;
}

const SEND_ERRORS: Record<string, string> = {
  bad_body: "Write something first (up to 1000 characters).",
  bad_mode: "Pick when the message disappears.",
  rate_limited: "Slow down a little.",
  not_member: "Your account can't send messages right now.",
  no_match: "This chat isn't available.",
  expired: "This match has expired.",
  blocked: "This chat isn't available.",
  not_your_move: "Wait for their first message.",
  bad_path: "Couldn't send that voice note.",
};

export type SendResult = { ok: true } | { ok: false; error: string };

const sendSchema = z.object({ match: z.uuid(), body: z.string().max(1000), mode: z.enum(["24h", "once"]) });

export async function sendText(match: string, body: string, mode: "24h" | "once"): Promise<SendResult> {
  const parsed = sendSchema.safeParse({ match, body, mode });
  if (!parsed.success) return { ok: false, error: SEND_ERRORS.bad_body };
  await requireUserId();
  const supabase = await userClient();
  const { data, error } = await supabase.rpc("send_message", {
    p_match: parsed.data.match,
    p_body: parsed.data.body,
    p_mode: parsed.data.mode,
  });
  if (error || !data) return { ok: false, error: "Couldn't send. Try again." };
  const r = data as { result: string };
  return r.result === "ok" ? { ok: true } : { ok: false, error: SEND_ERRORS[r.result] ?? "Couldn't send. Try again." };
}

const voiceSchema = z.object({
  match: z.uuid(),
  mode: z.enum(["24h", "once"]),
  duration: z.coerce.number().int().min(1).max(MAX_VOICE_MS),
});

export async function sendVoice(form: FormData): Promise<SendResult> {
  const uid = await requireUserId();
  const parsed = voiceSchema.safeParse({ match: form.get("match"), mode: form.get("mode"), duration: form.get("duration") });
  const file = form.get("audio");
  if (!parsed.success || !(file instanceof File)) return { ok: false, error: "Couldn't send that voice note." };
  if (file.size === 0 || file.size > MAX_VOICE_BYTES) return { ok: false, error: "Voice notes can be up to a minute long." };

  const buf = new Uint8Array(await file.arrayBuffer());
  const kind = sniffAudio(buf);
  if (!kind) return { ok: false, error: "Couldn't send that voice note." };

  const admin = serviceClient();
  // Check the send rules before anything reaches Storage.
  const { data: check } = await admin.rpc("voice_send_check", { p_sender: uid, p_match: parsed.data.match });
  if (check !== "ok") return { ok: false, error: SEND_ERRORS[check as string] ?? "Couldn't send that voice note." };

  const path = `${parsed.data.match}/${randomUUID()}.${kind.ext}`;
  const { error: upErr } = await admin.storage
    .from(VOICE_BUCKET)
    .upload(path, buf, { contentType: kind.contentType, upsert: false, cacheControl: "no-store" });
  if (upErr) return { ok: false, error: "Couldn't send that voice note." };

  const { data, error } = await admin.rpc("register_voice_message", {
    p_sender: uid,
    p_match: parsed.data.match,
    p_path: path,
    p_duration: parsed.data.duration,
    p_mode: parsed.data.mode,
  });
  const r = data as { result: string } | null;
  if (error || r?.result !== "ok") {
    await admin.storage.from(VOICE_BUCKET).remove([path]);
    return { ok: false, error: SEND_ERRORS[r?.result ?? ""] ?? "Couldn't send that voice note." };
  }
  return { ok: true };
}

const idSchema = z.uuid();

export type Opened = { kind: "text"; body: string } | { kind: "voice"; url: string } | null;

/** Opens a view-once message. The database deletes it for both people in the same step. */
export async function openOnce(messageId: string): Promise<Opened> {
  const id = idSchema.safeParse(messageId);
  if (!id.success) return null;
  await requireUserId();
  const supabase = await userClient();
  const { data } = await supabase.rpc("open_view_once", { p_message: id.data });
  const r = data as { kind: "text" | "voice"; body: string | null; media_path: string | null } | null;
  if (!r) return null;
  if (r.kind === "text" && r.body) return { kind: "text", body: r.body };
  if (r.kind === "voice" && r.media_path) {
    const url = await signVoicePath(r.media_path);
    return url ? { kind: "voice", url } : null;
  }
  return null;
}

/** A 60-second link to a 24-hour voice note, if the caller may play it. */
export async function voiceUrl(messageId: string): Promise<string | null> {
  const id = idSchema.safeParse(messageId);
  if (!id.success) return null;
  const uid = await requireUserId();
  if (!(await hit(limitKey("voice-url", uid), 200, 3600))) return null;
  const supabase = await userClient();
  const { data: path } = await supabase.rpc("voice_path_for", { p_message: id.data });
  return typeof path === "string" ? signVoicePath(path) : null;
}

export async function refreshMessages(matchId: string): Promise<ChatMessage[] | null> {
  const id = idSchema.safeParse(matchId);
  if (!id.success) return [];
  const uid = await requireUserId();
  // The chat polls every 20 s; this allows a few open tabs. Null = keep what you have.
  if (!(await hit(limitKey("chat-refresh", uid), 900, 3600))) return null;
  return loadMessages(id.data);
}
