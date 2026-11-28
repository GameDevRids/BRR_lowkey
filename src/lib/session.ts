import "server-only";
import { redirect } from "next/navigation";
import { userClient } from "@/lib/supabase/server";

/** The signed-in user's id and a client acting as them, or a redirect to sign in. */
export async function requireSession() {
  const supabase = await userClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (!sub) redirect("/join");
  return { supabase, userId: sub, aal: (data.claims as { aal?: string }).aal ?? "aal1" };
}

export type StaffRole = "admin" | "moderator" | "grievance_officer";

/**
 * Staff pages and actions. Redirects non-staff home and staff without a
 * two-factor session to /admin/mfa. The database checks both again.
 */
export async function requireStaff() {
  const s = await requireSession();
  const { data: role } = await s.supabase.rpc("my_staff_role");
  if (!role) redirect("/home");
  if (s.aal !== "aal2") redirect("/admin/mfa");
  return { ...s, role: role as StaffRole };
}
