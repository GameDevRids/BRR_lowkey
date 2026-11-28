"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { closeRoom, liveKitConfig } from "@/lib/livekit";
import { PHOTO_BUCKET, removeFiles } from "@/lib/photos";
import { requireSession } from "@/lib/session";
import { serviceClient } from "@/lib/supabase/server";

export type Result = { ok: true; message?: string } | { ok: false; error: string };

const uuid = z.uuid();

async function closeCalls(callIds: unknown) {
  const cfg = liveKitConfig();
  if (!cfg || !Array.isArray(callIds)) return;
  await Promise.all(callIds.filter((c): c is string => typeof c === "string").map((c) => closeRoom(cfg, c)));
}

export async function setVisibility(paused: boolean | null, hideOwnCollege: boolean | null): Promise<Result> {
  const { supabase } = await requireSession();
  const { data } = await supabase.rpc("set_visibility", { p_paused: paused, p_hide_own_college: hideOwnCollege });
  revalidatePath("/safety");
  return data ? { ok: true } : { ok: false, error: "Couldn't save that. Try again in a bit." };
}

export async function sendFeedback(body: string): Promise<Result> {
  const text = z.string().trim().min(1).max(2000).safeParse(body);
  if (!text.success) return { ok: false, error: "Write your feedback first (up to 2000 characters)." };
  const { supabase } = await requireSession();
  const { data } = await supabase.rpc("send_feedback", { p_body: text.data });
  if (data === "ok") return { ok: true, message: "Thanks. We read every message." };
  return { ok: false, error: data === "rate_limited" ? "That's a lot of feedback for one day. Thank you!" : "Couldn't send. Try again." };
}

export async function blockUser(target: string): Promise<Result> {
  const id = uuid.safeParse(target);
  if (!id.success) return { ok: false, error: "Couldn't block." };
  const { supabase } = await requireSession();
  const { data } = await supabase.rpc("block_user", { p_target: id.data });
  const r = data as { result: string; calls?: string[] } | null;
  if (r?.result !== "ok") return { ok: false, error: "Couldn't block. Try again." };
  await closeCalls(r.calls);
  revalidatePath("/chats", "layout");
  return { ok: true, message: "Blocked. You won't see each other again." };
}

export async function unmatch(matchId: string): Promise<Result> {
  const id = uuid.safeParse(matchId);
  if (!id.success) return { ok: false, error: "Couldn't unmatch." };
  const { supabase } = await requireSession();
  const { data } = await supabase.rpc("unmatch", { p_match: id.data });
  const r = data as { result: string; calls?: string[] } | null;
  if (r?.result !== "ok") return { ok: false, error: "Couldn't unmatch." };
  await closeCalls(r.calls);
  revalidatePath("/chats", "layout");
  return { ok: true, message: "Unmatched." };
}

const REASONS = ["harassment", "fake_profile", "shared_content", "intimate_image", "underage", "spam", "other"] as const;
const reportSchema = z.object({ target: z.uuid(), reason: z.enum(REASONS), details: z.string().max(1000) });

export async function reportUser(target: string, reason: (typeof REASONS)[number], details: string): Promise<Result> {
  const parsed = reportSchema.safeParse({ target, reason, details });
  if (!parsed.success) return { ok: false, error: "Pick a reason (details up to 1000 characters)." };
  const { supabase } = await requireSession();
  const { data } = await supabase.rpc("report_user", {
    p_target: parsed.data.target,
    p_reason: parsed.data.reason,
    p_details: parsed.data.details,
  });
  const r = data as { result: string; report_id?: string; calls?: string[]; copy?: { bucket: string; path: string }[] } | null;
  if (r?.result === "rate_limited") return { ok: false, error: "You've sent several reports today. Contact the grievance officer for more help." };
  if (r?.result !== "ok" || !r.report_id) return { ok: false, error: "Couldn't send the report. Try again." };

  await closeCalls(r.calls);
  // Copy the reported person's photos and voice notes into the private evidence
  // bucket now, before they can be deleted or expire.
  const admin = serviceClient();
  for (const [i, f] of (r.copy ?? []).entries()) {
    const to = `${r.report_id}/${i}-${f.bucket}-${f.path.split("/").pop()}`;
    const { error } = await admin.storage.from(f.bucket).copy(f.path, to, { destinationBucket: "evidence" });
    if (!error) await admin.rpc("add_evidence_file", { p_report: r.report_id, p_path: to });
  }
  revalidatePath("/chats", "layout");
  return {
    ok: true,
    message:
      reason === "intimate_image"
        ? "Reported and blocked. Our team reviews intimate-image reports urgently, and their profile is hidden meanwhile."
        : "Reported and blocked. They aren't told who reported them.",
  };
}

const grievanceSchema = z.object({
  category: z.enum(["ncii", "content", "account", "data_rights", "other"]),
  description: z.string().trim().min(10, "Describe the problem in at least 10 characters.").max(4000),
});

export type GrievanceResult = { ok: true; ticket: string; code: string } | { ok: false; error: string };

export async function fileGrievance(category: string, description: string): Promise<GrievanceResult> {
  const parsed = grievanceSchema.safeParse({ category, description });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { supabase } = await requireSession();
  const { data } = await supabase.rpc("file_grievance", { p_category: parsed.data.category, p_description: parsed.data.description });
  const r = data as { result: string; ticket?: string; tracking_code?: string } | null;
  if (r?.result === "ok" && r.ticket && r.tracking_code) return { ok: true, ticket: r.ticket, code: r.tracking_code };
  return { ok: false, error: r?.result === "rate_limited" ? "You've filed several today. We're on it." : "Couldn't file it. Try again." };
}

/**
 * Account deletion (DPDP erasure and consent withdrawal). Withdraws consent and
 * queues files, then deletes the auth user, which removes the profile, photos,
 * swipes, matches, messages and calls. Report evidence and complaint records
 * are kept as described in the retention policy.
 */
export async function deleteAccount(confirmation: string): Promise<Result> {
  if (confirmation.trim().toUpperCase() !== "DELETE") return { ok: false, error: "Type DELETE to confirm." };
  const { supabase, userId } = await requireSession();
  const { data: paths } = await supabase.from("photos").select("path");
  const { data } = await supabase.rpc("prepare_account_deletion");
  if ((data as { result?: string } | null)?.result !== "ok") return { ok: false, error: "Couldn't delete your account. Try again." };

  const admin = serviceClient();
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) return { ok: false, error: "Your account is closed, but deletion didn't finish. Contact the grievance officer." };
  await removeFiles(PHOTO_BUCKET, ((paths ?? []) as { path: string }[]).map((p) => p.path));
  await supabase.auth.signOut();
  redirect("/join");
}
