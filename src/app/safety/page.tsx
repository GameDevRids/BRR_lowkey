import { Dock } from "@/components/dock";
import { Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";
import { userClient } from "@/lib/supabase/server";
import { testSignupUntil } from "@/lib/test-signup";
import { SafetyPanel } from "./panel";

export default async function SafetyPage() {
  await requireAccount("member");
  const supabase = await userClient();
  const [{ data: profile }, { data: grievances }, { data: role }, testing] = await Promise.all([
    supabase.from("profiles").select("paused, hide_own_college").maybeSingle<{ paused: boolean; hide_own_college: boolean }>(),
    supabase.rpc("my_grievances"),
    supabase.rpc("my_staff_role"),
    testSignupUntil(),
  ]);
  return (
    <>
      <Header />
      <Main>
        <h2 className="text-[28px]">Your privacy</h2>
        <SafetyPanel
          paused={profile?.paused ?? false}
          hideOwnCollege={profile?.hide_own_college ?? false}
          grievances={(grievances ?? []) as { ticket: string; category: string; status: string; resolve_due: string; outcome: string | null }[]}
          isStaff={Boolean(role)}
          testing={Boolean(testing)}
        />
      </Main>
      <Dock current="/safety" />
    </>
  );
}
