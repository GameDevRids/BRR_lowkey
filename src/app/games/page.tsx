import Link from "next/link";
import { EmptyState, Header, Main } from "@/components/ui";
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
          <EmptyState icon="M8.2 8.4h7.6a4.4 4.4 0 0 1 4.2 5.7l-.7 2.2a2.2 2.2 0 0 1-3.7 1l-1.9-1.8h-3.4l-1.9 1.8a2.2 2.2 0 0 1-3.7-1l-.7-2.2a4.4 4.4 0 0 1 4.2-5.7zM8.2 11v3M6.7 12.5h3M15.6 11.8h.01M17.4 13.6h.01" title="Games need a match">
            <p className="text-mute">Like a few people, and play once you match.</p>
            <Link className="btn-main mt-1 w-full" href="/home">
              Start swiping
            </Link>
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-2">
            {matches.map((m) => (
              <li key={m.matchId} className="surface flex flex-col gap-2.5 rounded-box p-3.5">
                <b>
                  {m.nickname}, {m.age}
                </b>
                <StartButtons matchId={m.matchId} name={m.nickname} />
              </li>
            ))}
          </ul>
        )}
      </Main>
    </>
  );
}
