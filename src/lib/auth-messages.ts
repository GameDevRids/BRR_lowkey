import { z } from "zod";

export const WRONG_CREDENTIALS = "Wrong email or password.";
export const SERVER_PROBLEM = "Something went wrong on our side. Try again in a minute.";

// bcrypt (used by Supabase Auth) ignores bytes past 72, so cap there.
export const passwordSchema = z.string().min(8, "Use at least 8 characters.").max(72, "Use 72 characters or fewer.");

/**
 * One generic message for every credential problem (unknown email, wrong
 * password, banned or unconfirmed account), so sign-in never reveals which
 * emails have accounts. Only server-side failures get a different message.
 */
export function signInFailure(error: { status?: number } | null | undefined): string {
  if (!error) return SERVER_PROBLEM;
  return error.status !== undefined && error.status >= 400 && error.status < 500 ? WRONG_CREDENTIALS : SERVER_PROBLEM;
}

/** Create-account failures: an existing email is told to sign in; nothing is ever changed on it. */
export function createFailure(error: { status?: number; code?: string } | null | undefined): string {
  if (error?.code === "email_exists" || error?.code === "user_already_exists" || error?.status === 422) {
    return "An account with this email already exists. Sign in instead.";
  }
  return SERVER_PROBLEM;
}
