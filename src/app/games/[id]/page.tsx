import { notFound } from "next/navigation";
import { Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";
import { loadMatches } from "@/lib/deck";
import { userClient } from "@/lib/supabase/server";
import { Play, type GameState } from "./play";

export default async function GamePage({ params }: PageProps<"/games/[id]">) {
  const { id } = await params;
  await requireAccount("member");
  const supabase = await userClient();
  // game_state is null unless the caller is in this game's live match (and it hasn't expired).
  const { data } = await supabase.rpc("game_state", { p_game: id });
  const state = data as GameState | null;
  if (!state) notFound();
  const other = (await loadMatches()).find((m) => m.matchId === state.match_id);
  return (
    <>
      <Header />
      <Main>
        <Play state={state} name={other?.nickname ?? "your match"} />
      </Main>
    </>
  );
}
