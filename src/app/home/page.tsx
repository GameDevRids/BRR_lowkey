import Link from "next/link";
import { InstallTip } from "@/app/join/install-tip";
import { Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";
import { loadDeck } from "@/lib/deck";
import { userClient } from "@/lib/supabase/server";
import { Deck } from "./deck";

export default async function HomePage() {
  await requireAccount("member");
  const supabase = await userClient();
  const [{ data: colleges }, cards, { data: me }] = await Promise.all([
    supabase.from("colleges").select("id, short_name").order("id"),
    loadDeck(null, []),
    supabase.from("profiles").select("paused").maybeSingle<{ paused: boolean }>(),
  ]);
  return (
    <>
      <Header
        right={
          <Link className="tag" href="/profile">
            My profile
          </Link>
        }
      />
      <Main>
        {me?.paused ? (
          <div className="box">
            <h2 className="text-[28px]">Profile paused</h2>
            <p>Nobody new sees you, and you can&apos;t swipe. Your chats still work.</p>
            <Link className="btn-alt" href="/safety">
              Turn it back on in Safety
            </Link>
          </div>
        ) : (
          <Deck initial={cards} colleges={(colleges ?? []) as { id: number; short_name: string }[]} />
        )}
        <InstallTip hasMatch={false} />
      </Main>
    </>
  );
}
