"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getMyAccount, homeFor } from "@/lib/account";
import { normalizeEmail } from "@/lib/email";
import { openSignupUntil } from "@/lib/open-signup";
import { clientIp, hit, limitKey } from "@/lib/rate-limit";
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
  if (!email) return { error: "Enter a valid email address." };

  const ip = await clientIp();
  // Testers often share one network, so testing mode allows more codes per IP.
  const perIp = (await openSignupUntil()) ? 60 : 10;
  const [ipOk, emailOk, emailDayOk] = await Promise.all([
    hit(limitKey("otp-ip", ip), perIp, 3600),
    hit(limitKey("otp-email", email), 3, 600),
    hit(limitKey("otp-email-day", email), 8, 86400),
  ]);
  if (!ipOk || !emailOk || !emailDayOk) return { error: "Too many codes asked for. Wait a few minutes and try again." };

  const { data: college, error: collegeError } = await serviceClient().rpc("signup_college", { p_email: email });
  if (collegeError) return { error: "Something went wrong. Try again." };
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

  const ip = await clientIp();
  const [ipOk, emailOk] = await Promise.all([
    hit(limitKey("verify-ip", ip), 30, 3600),
    hit(limitKey("verify-email", email), 5, 600),
  ]);
  if (!ipOk || !emailOk) return { error: "Too many tries. Ask for a new code in a few minutes." };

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
