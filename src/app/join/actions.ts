"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getMyAccount, homeFor } from "@/lib/account";
import { normalizeEmail } from "@/lib/email";
import { checkAll, clientIp, limitMessage } from "@/lib/rate-limit";
import { serviceClient, userClient } from "@/lib/supabase/server";

// The email waits in an httpOnly cookie between the two steps, so it never
// appears in a URL, the browser history or a log line.
const PENDING = "lk_pending_email";

export type FormState = { error?: string };

const emailSchema = z.object({ email: z.string().max(254) });
const codeSchema = z.object({ code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code.") });

export async function requestCode(_: FormState, form: FormData): Promise<FormState> {
  const parsed = emailSchema.safeParse({ email: form.get("email") });
  const email = parsed.success ? normalizeEmail(parsed.data.email) : null;
  if (!email) return { error: "Enter a valid college email." };

  const limits = await checkAll([
    // A whole campus can share one Wi-Fi address, so the IP limit is loose; the
    // per-email limits are what protect each inbox.
    ["otp-ip", await clientIp(), 300, 3600],
    ["otp-email", email, 3, 600],
    ["otp-email-day", email, 8, 86400],
  ]);
  const blocked = limitMessage(limits, (wait) => `Too many codes asked for. Try again in ${wait}.`);
  if (blocked) return { error: blocked };

  const { data: college, error: collegeError } = await serviceClient().rpc("signup_college", { p_email: email });
  if (collegeError) {
    console.error("signup_college_failed", { code: collegeError.code ?? "no_code" });
    return { error: "Sign-in is unavailable right now. Try again shortly." };
  }
  if (college === null) return { error: "Use your college email from one of the three partner colleges." };

  const supabase = await userClient();
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) return { error: "We couldn't send a code just now. Try again in a minute." };

  (await cookies()).set(PENDING, email, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/join",
    maxAge: 600,
  });
  redirect("/join/code");
}

export async function verifyCode(_: FormState, form: FormData): Promise<FormState> {
  const store = await cookies();
  const email = store.get(PENDING)?.value;
  if (!email) return { error: "Your code request has expired. Start again." };

  const parsed = codeSchema.safeParse({ code: String(form.get("code") ?? "").replace(/\s/g, "") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const limits = await checkAll([
    ["verify-ip", await clientIp(), 600, 3600], // shared campus Wi-Fi: about two tries per code the IP may request
    ["verify-email", email, 5, 600], // what stops guessing: 5 tries per 10 minutes per email
  ]);
  const blocked = limitMessage(limits, (wait) => `Too many tries. Ask for a new code in ${wait}.`);
  if (blocked) return { error: blocked };

  const supabase = await userClient();
  const { error } = await supabase.auth.verifyOtp({ email, token: parsed.data.code, type: "email" });
  if (error) return { error: "That code didn't work or has expired." };

  store.delete({ name: PENDING, path: "/join" });
  const { account } = await getMyAccount();
  redirect(homeFor(account));
}

export async function hasPendingEmail(): Promise<boolean> {
  return Boolean((await cookies()).get(PENDING)?.value);
}

export async function signOut(): Promise<void> {
  const supabase = await userClient();
  await supabase.auth.signOut();
  redirect("/");
}
