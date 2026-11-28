"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { closeRoom, liveKitConfig } from "@/lib/livekit";
import { requireStaff } from "@/lib/session";
import { serviceClient } from "@/lib/supabase/server";

export type AdminResult = { ok: true; message?: string } | { ok: false; error: string };

const status = z.enum(["open", "in_review", "actioned", "dismissed"]);

export async function updateReport(id: string, s: string, resolution: string): Promise<AdminResult> {
  const p = z.object({ id: z.uuid(), s: status, resolution: z.string().max(2000) }).safeParse({ id, s, resolution });
  if (!p.success) return { ok: false, error: "Check the status and note." };
  const { supabase } = await requireStaff();
  const { data, error } = await supabase.rpc("admin_update_report", { p_report: p.data.id, p_status: p.data.s, p_resolution: p.data.resolution });
  if (error || !data) return { ok: false, error: "Not saved (are you allowed to do this?)." };
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Saved." };
}

export async function banUser(userId: string, reason: string): Promise<AdminResult> {
  const p = z.object({ userId: z.uuid(), reason: z.string().trim().min(3).max(200) }).safeParse({ userId, reason });
  if (!p.success) return { ok: false, error: "Give a reason (3–200 characters)." };
  const { supabase } = await requireStaff();
  const { data } = await supabase.rpc("admin_ban_user", { p_user: p.data.userId, p_reason: p.data.reason });
  const r = data as { result: string; calls?: string[] } | null;
  if (r?.result !== "ok") return { ok: false, error: r?.result === "is_staff" ? "Staff accounts can't be banned here." : "Not banned." };
  // Stop their sessions working, and cut any live calls.
  await serviceClient().auth.admin.updateUserById(p.data.userId, { ban_duration: "876000h" });
  const cfg = liveKitConfig();
  if (cfg) await Promise.all((r.calls ?? []).map((c) => closeRoom(cfg, c)));
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Banned. Their email can't be used to sign up again." };
}

export async function updateGrievance(id: string, s: string, outcome: string, acknowledge: boolean): Promise<AdminResult> {
  const p = z.object({ id: z.uuid(), s: status, outcome: z.string().max(4000), acknowledge: z.boolean() }).safeParse({ id, s, outcome, acknowledge });
  if (!p.success) return { ok: false, error: "Check the status and outcome." };
  const { supabase } = await requireStaff();
  const { data, error } = await supabase.rpc("admin_update_grievance", {
    p_id: p.data.id,
    p_status: p.data.s,
    p_outcome: p.data.outcome,
    p_acknowledge: p.data.acknowledge,
  });
  if (error || !data) return { ok: false, error: "Not saved (are you allowed to do this?)." };
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Saved." };
}

export async function logOrder(source: string, reference: string, description: string, receivedAt: string): Promise<AdminResult> {
  const p = z
    .object({ source: z.enum(["government", "court"]), reference: z.string().trim().min(2).max(200), description: z.string().trim().min(3).max(4000), receivedAt: z.iso.datetime({ local: true }) })
    .safeParse({ source, reference, description, receivedAt });
  if (!p.success) return { ok: false, error: "Fill in every field." };
  const { supabase } = await requireStaff();
  // The form gives local India time; store it as an instant.
  const received = new Date(`${p.data.receivedAt}+05:30`).toISOString();
  const { data } = await supabase.rpc("admin_log_order", {
    p_source: p.data.source,
    p_reference: p.data.reference,
    p_description: p.data.description,
    p_received: received,
  });
  const r = data as { result: string; ticket?: string } | null;
  if (r?.result !== "ok") return { ok: false, error: "Not logged (check the fields and your role)." };
  revalidatePath("/admin", "layout");
  return { ok: true, message: `Logged as ${r.ticket}. The 3-hour clock started at receipt.` };
}

export async function unlockAge(userId: string, note: string): Promise<AdminResult> {
  const p = z.object({ userId: z.uuid(), note: z.string().trim().min(3).max(200) }).safeParse({ userId, note });
  if (!p.success) return { ok: false, error: "Say how age was checked." };
  const { supabase } = await requireStaff();
  const { data } = await supabase.rpc("admin_unlock_age", { p_user: p.data.userId, p_note: p.data.note });
  return data ? { ok: true, message: "Unlocked. They can finish joining." } : { ok: false, error: "Not unlocked." };
}
