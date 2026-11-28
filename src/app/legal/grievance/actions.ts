"use server";

import { z } from "zod";
import { clientIp, hit, limitKey } from "@/lib/rate-limit";
import { serviceClient } from "@/lib/supabase/server";

export type FileState = { error?: string; ticket?: string; code?: string };

const schema = z.object({
  category: z.enum(["ncii", "content", "account", "data_rights", "other"]),
  contact: z.email("Enter an email address we can reply to.").max(254),
  description: z.string().trim().min(10, "Describe the problem in at least 10 characters.").max(4000),
});

/** Public complaint form: no account needed (for people who aren't users too). */
export async function filePublic(_: FileState, form: FormData): Promise<FileState> {
  const parsed = schema.safeParse({ category: form.get("category"), contact: form.get("contact"), description: form.get("description") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!(await hit(limitKey("grievance-ip", await clientIp()), 30, 86400))) return { error: "Too many complaints from this network today. Email the grievance officer instead." };
  const { data } = await serviceClient().rpc("file_public_grievance", {
    p_category: parsed.data.category,
    p_contact: parsed.data.contact,
    p_description: parsed.data.description,
  });
  const r = data as { result: string; ticket?: string; tracking_code?: string } | null;
  if (r?.result !== "ok" || !r.ticket || !r.tracking_code) return { error: "Couldn't file it. Try again or email the grievance officer." };
  return { ticket: r.ticket, code: r.tracking_code };
}

export type StatusState = {
  error?: string;
  result?: { ticket: string; status: string; acknowledged: boolean; resolve_due: string; resolved_at: string | null; outcome: string | null };
};

export async function checkStatus(_: StatusState, form: FormData): Promise<StatusState> {
  const ticket = String(form.get("ticket") ?? "").trim().slice(0, 32);
  const code = String(form.get("code") ?? "").trim().slice(0, 64);
  if (!ticket || !code) return { error: "Enter the ticket number and tracking code." };
  if (!(await hit(limitKey("grievance-status-ip", await clientIp()), 30, 3600))) return { error: "Too many lookups. Try again later." };
  const { data } = await serviceClient().rpc("grievance_status", { p_ticket: ticket, p_code: code });
  if (!data) return { error: "No complaint matches that ticket and code." };
  return { result: data as NonNullable<StatusState["result"]> };
}
