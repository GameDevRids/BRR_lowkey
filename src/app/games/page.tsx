import Link from "next/link";
import { Dock } from "@/components/dock";
import { Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";
import { loadMatches } from "@/lib/deck";
import { StartButtons } from "./start";

export default async function GamesPage({ searchParams }: PageProps<"/games">) {
  await requireAccount("member");
  const { match } = await searchParams;
  const all = await loadMatches();
  // From a chat: just that match.
  const matches = typeof match === "string" ? all.filter((m) => m.matchId === match) : all;
  return (
    <>
      <Header />
      <Main>
        <h2 className="text-[28px]">Games</h2>
        <p className="text-mute">
          Play with a match. <b>This or That</b>: pick sides, then compare. <b>Two Truths and a Lie</b>: spot their fib. Only
          the two of you see a game, and it disappears with your chat after 24 hours.
        </p>
        {matches.length === 0 ? (
          <div className="box">
            <p>Games are for matches. Like a few people, and play once you match.</p>
            <Link className="btn-main" href="/home">
              Start swiping
            </Link>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {matches.map((m) => (
              <li key={m.matchId} className="glass flex flex-col gap-2.5 rounded-box p-3.5">
                <b>
                  {m.nickname}, {m.age}
                </b>
                <StartButtons matchId={m.matchId} name={m.nickname} />
              </li>
            ))}
          </ul>
        )}
      </Main>
      <Dock current="/games" />
    </>
  );
}
