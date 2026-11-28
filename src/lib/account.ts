import "server-only";
import { redirect } from "next/navigation";
import { userClient } from "@/lib/supabase/server";

export type AccountStatus = "pending" | "active" | "age_locked" | "banned" | "deleted";

export type MyAccount = {
  status: AccountStatus;
  college_name: string;
  age: number | null;
};

/**
 * The signed-in user's own account. `signedIn` with a null account means the
 * session exists but there is no usable account (should not happen; the
 * database creates one for every allowed sign-up).
 */
export async function getMyAccount(): Promise<{ signedIn: boolean; account: MyAccount | null }> {
  const supabase = await userClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return { signedIn: false, account: null };
  const { data, error } = await supabase.rpc("my_account").maybeSingle<MyAccount>();
  if (error || !data) return { signedIn: true, account: null };
  return { signedIn: true, account: { status: data.status, college_name: data.college_name, age: data.age } };
}

/** Where a signed-in user in this state belongs. */
export function homeFor(status: AccountStatus | undefined): string {
  switch (status) {
    case "active":
      return "/home";
    case "pending":
      return "/onboarding";
    case "age_locked":
      return "/locked";
    default:
      // banned, deleted or missing: a page that explains and signs them out.
      return "/goodbye";
  }
}

/** Use at the top of a page: sends the user to the right place unless their status is allowed. */
export async function requireStatus(...allowed: AccountStatus[]): Promise<MyAccount> {
  const { signedIn, account } = await getMyAccount();
  if (!signedIn) redirect("/join");
  if (!account || !allowed.includes(account.status)) redirect(homeFor(account?.status));
  return account;
}
