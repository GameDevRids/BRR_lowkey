import Link from "next/link";
import { Dock } from "@/components/dock";
import { Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";
import { loadDeck } from "@/lib/deck";
import { userClient } from "@/lib/supabase/server";
import { Deck } from "./deck";

export default async function HomePage() {
  await requireAccount("member");
  const supabase = await userClient();
  const [{ data: colleges }, cards] = await Promise.all([
    supabase.from("colleges").select("id, short_name").order("id"),
    loadDeck(null, []),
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
        <Deck initial={cards} colleges={(colleges ?? []) as { id: number; short_name: string }[]} />
      </Main>
      <Dock current="/home" />
    </>
  );
}
