"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { NOTICE_VERSION } from "@/lib/notice";
import { userClient } from "@/lib/supabase/server";

export type OnboardingState = { error?: string };

const schema = z.object({
  dob: z.iso.date(),
  core: z.literal("on"),
  rules: z.literal("on"),
});

const MESSAGES: Record<string, string> = {
  rate_limited: "Too many tries. Wait a little and try again.",
  bad_dob: "Add your real date of birth.",
  consent_missing: "Turn on both switches to continue.",
  already_done: "You have already finished joining.",
};

export async function completeOnboarding(_: OnboardingState, form: FormData): Promise<OnboardingState> {
  const parsed = schema.safeParse({ dob: form.get("dob"), core: form.get("core"), rules: form.get("rules") });
  if (!parsed.success) {
    const missingSwitch = parsed.error.issues.some((i) => i.path[0] === "core" || i.path[0] === "rules");
    return { error: missingSwitch ? MESSAGES.consent_missing : MESSAGES.bad_dob };
  }

  const supabase = await userClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) redirect("/join");

  const { data, error } = await supabase.rpc("complete_onboarding", {
    p_dob: parsed.data.dob,
    p_core_consent: true,
    p_rules_accepted: true,
    p_notice_version: NOTICE_VERSION,
  });
  if (error) return { error: "Something went wrong. Try again." };

  switch (data) {
    case "ok":
    case "already_done":
      redirect("/profile/setup");
    case "under_18":
    case "age_locked":
      redirect("/locked");
    case "no_account":
      redirect("/goodbye");
    default:
      return { error: MESSAGES[data as string] ?? "Something went wrong. Try again." };
  }
}
