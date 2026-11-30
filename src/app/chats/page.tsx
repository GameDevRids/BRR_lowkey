import Link from "next/link";
import { InstallTip } from "@/app/join/install-tip";
import { Avatar } from "@/components/avatar";
import { Slide } from "@/components/slide";
import { Header, Main } from "@/components/ui";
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
          <div className="box">
            <p>No matches yet. Like a few people and they show up here.</p>
            <Link className="btn-main" href="/home">
              Start swiping
            </Link>
          </div>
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
