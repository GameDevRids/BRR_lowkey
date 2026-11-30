/* eslint-disable @next/next/no-img-element -- photos use short-lived signed URLs */
import Link from "next/link";
import { Dock } from "@/components/dock";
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
                <Link href={`/chats/${m.matchId}`} className="glass flex items-center gap-3.5 rounded-box p-3">
                {m.photo ? (
                  <img src={m.photo} alt="" className="size-14 flex-none rounded-full object-cover" />
                ) : (
                  <span className="grid size-14 flex-none place-items-center rounded-full text-[23px] font-bold text-plum" style={{ background: "var(--grad)" }}>
                    {m.nickname.slice(0, 1).toUpperCase()}
                  </span>
                )}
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
      </Main>
      <Dock current="/chats" />
    </>
  );
}
