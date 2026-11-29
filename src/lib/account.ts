import "server-only";
import { redirect } from "next/navigation";
import { userClient } from "@/lib/supabase/server";

// test_ended: a testing-mode account after testing mode switched off.
export type AccountStatus = "pending" | "active" | "age_locked" | "banned" | "deleted" | "test_ended";

export type MyAccount = {
  status: AccountStatus;
  college_name: string;
  age: number | null;
  profile_complete: boolean;
  is_test: boolean;
};

/**
 * The signed-in user's own account. `signedIn` with a null account means the
 * session exists but there is no usable account (should not happen; the
 * database creates one for every allowed sign-up).
 */
export async function getMyAccount(): Promise<{ signedIn: boolean; account: MyAccount | null; userId: string | null }> {
  const supabase = await userClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub ?? null;
  if (!userId) return { signedIn: false, account: null, userId: null };
  const { data, error } = await supabase.rpc("my_account").maybeSingle<MyAccount>();
  if (error || !data) return { signedIn: true, account: null, userId };
  return {
    signedIn: true,
    userId,
    account: {
      status: data.status,
      college_name: data.college_name,
      age: data.age,
      profile_complete: data.profile_complete,
      is_test: data.is_test,
    },
  };
}

/** Where a signed-in user in this state belongs. */
export function homeFor(account: Pick<MyAccount, "status" | "profile_complete"> | null | undefined): string {
  switch (account?.status) {
    case "active":
      return account.profile_complete ? "/home" : "/profile/setup";
    case "pending":
      return "/onboarding";
    case "age_locked":
      return "/locked";
    default:
      // banned, deleted or missing: a page that explains and signs them out.
      return "/goodbye";
  }
}

type Need = "pending" | "age_locked" | "setup" | "member";

/**
 * Use at the top of a page. Redirects unless the user is in the given state:
 * "setup" = active, profile may be unfinished; "member" = active with a complete profile.
 */
export async function requireAccount(need: Need): Promise<MyAccount & { userId: string }> {
  const { signedIn, account, userId } = await getMyAccount();
  if (!signedIn || !userId) redirect("/join");
  const ok =
    account &&
    ((need === "pending" && account.status === "pending") ||
      (need === "age_locked" && account.status === "age_locked") ||
      (need === "setup" && account.status === "active") ||
      (need === "member" && account.status === "active" && account.profile_complete));
  if (!ok) redirect(homeFor(account));
  return { ...account, userId };
}
