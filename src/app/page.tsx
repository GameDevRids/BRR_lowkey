import { redirect } from "next/navigation";
import { getMyAccount, homeFor } from "@/lib/account";

export default async function Root() {
  const { signedIn, account } = await getMyAccount();
  redirect(signedIn ? homeFor(account?.status) : "/join");
}
