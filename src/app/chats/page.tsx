import Link from "next/link";
import { InstallTip } from "@/app/join/install-tip";
import { Avatar } from "@/components/avatar";
import { Slide } from "@/components/slide";
import { EmptyState, Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";
import { loadMatches } from "@/lib/deck";

export default async function ChatsPage() {
  await requireAccount("member");
  const matches = await loadMatches();
  return (
    <>
      <Header />
      <Main>
        <Slide>
        <h2 className="text-[28px]">Chats</h2>
        {matches.length === 0 ? (
          <EmptyState icon="M12 4.6c4.3 0 7.8 2.8 7.8 6.3S16.3 17.2 12 17.2c-.9 0-1.8-.1-2.6-.4L5.6 18.6l1-3C5.3 14.4 4.2 12.8 4.2 10.9c0-3.5 3.5-6.3 7.8-6.3z" title="No chats yet">
            <p className="text-mute">Like a few people. When it&apos;s mutual, your chat shows up here.</p>
            <Link className="btn-main mt-1 w-full" href="/home">
              Start swiping
            </Link>
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-2">
            {matches.map((m) => (
              <li key={m.matchId}>
                <Link href={`/chats/${m.matchId}`} transitionTypes={["nav-forward"]} className="surface press flex items-center gap-3.5 rounded-box p-3">
                <Avatar src={m.photo} name={m.nickname} />
                <span className="min-w-0">
                  <b>
                    {m.nickname}, {m.age}
                  </b>
                  <br />
                  <span className="text-[13px] text-mute">{m.iMove === "open" ? "Tap to open the chat." : "New match. Either of you can say hi."}</span>
                </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[13px] text-mute">Messages disappear 24 hours after they&apos;re sent, or after one view.</p>
        <InstallTip hasMatch={matches.length > 0} />
        </Slide>
      </Main>
    </>
  );
}
