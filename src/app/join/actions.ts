"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getMyAccount, homeFor } from "@/lib/account";
import { createFailure, passwordSchema, SERVER_PROBLEM, signInFailure, WRONG_CREDENTIALS } from "@/lib/auth-messages";
import { normalizeEmail } from "@/lib/email";
import { testSignupUntil } from "@/lib/test-signup";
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
  const [ipOk, emailOk, emailDayOk] = await Promise.all([
    // A whole campus can share one Wi-Fi address, so the IP limit is loose; the
    // per-email limits are what protect each inbox.
    hit(limitKey("otp-ip", ip), 300, 3600),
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
    hit(limitKey("verify-ip", ip), 1000, 3600), // shared campus Wi-Fi, as above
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

// ---------------------------------------------------------------------------
// Testing mode only: email + password. Both actions refuse unless testing mode
// is on, and the account is a test account (see migration 0009).
// ---------------------------------------------------------------------------
const NOT_TESTING = "Password sign-in is only open during testing. Use your college email instead.";

function readCredentials(form: FormData) {
  const email = normalizeEmail(String(form.get("email") ?? "").slice(0, 254));
  const password = passwordSchema.safeParse(String(form.get("password") ?? ""));
  return { email, password };
}

export async function createAccount(_: FormState, form: FormData): Promise<FormState> {
  if (!(await testSignupUntil())) return { error: NOT_TESTING };
  const { email, password } = readCredentials(form);
  if (!email) return { error: "Enter a valid email address." };
  if (!password.success) return { error: password.error.issues[0].message };

  const ip = await clientIp();
  const [ipOk, emailOk] = await Promise.all([
    hit(limitKey("pw-create-ip", ip), 60, 3600), // testers often share one network
    hit(limitKey("pw-create-email", email), 5, 86400),
  ]);
  if (!ipOk || !emailOk) return { error: "Too many accounts created from here. Try again later." };

  // Same gate as the code flow: testing-mode college, and banned emails refused.
  const admin = serviceClient();
  const { data: college, error: collegeError } = await admin.rpc("signup_college", { p_email: email });
  if (collegeError) return { error: SERVER_PROBLEM };
  if (college === null) return { error: "This email can't be used to join lowkey." };

  // createUser never touches an existing account: an existing email is an error.
  const { error: createError } = await admin.auth.admin.createUser({
    email,
    password: password.data,
    email_confirm: true,
    app_metadata: { lowkey_test: true },
  });
  if (createError) return { error: createFailure(createError) };

  const supabase = await userClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password: password.data });
  if (error) return { error: signInFailure(error) };
  const { account } = await getMyAccount();
  redirect(homeFor(account));
}

export async function signInWithPassword(_: FormState, form: FormData): Promise<FormState> {
  if (!(await testSignupUntil())) return { error: NOT_TESTING };
  const { email, password } = readCredentials(form);
  // Malformed input gets the same answer as a wrong password.
  if (!email || !password.success) return { error: WRONG_CREDENTIALS };

  const ip = await clientIp();
  const [ipOk, emailOk] = await Promise.all([
    hit(limitKey("pw-signin-ip", ip), 300, 3600),
    hit(limitKey("pw-signin-email", email), 10, 600), // slows password guessing per account
  ]);
  if (!ipOk || !emailOk) return { error: "Too many tries. Wait a few minutes and try again." };

  const supabase = await userClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password: password.data });
  if (error) return { error: signInFailure(error) };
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
