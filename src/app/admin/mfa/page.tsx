import { redirect } from "next/navigation";
import { Header, Main } from "@/components/ui";
import { requireSession } from "@/lib/session";
import { MfaSetup } from "./setup";

export default async function MfaPage() {
  const { supabase, aal } = await requireSession();
  const { data: role } = await supabase.rpc("my_staff_role");
  if (!role) redirect("/home");
  if (aal === "aal2") redirect("/admin");
  return (
    <>
      <Header />
      <Main>
        <h2 className="text-[28px]">Two-factor check</h2>
        <p className="text-mute">The safety console needs a code from an authenticator app every session.</p>
        <MfaSetup />
      </Main>
    </>
  );
}
