import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { Slide } from "@/components/slide";
import { requireAccount } from "@/lib/account";
import { loadMessages } from "@/lib/chat";
import { loadMatches } from "@/lib/deck";
import { userClient } from "@/lib/supabase/server";
import { Chat } from "./chat";

export default async function ChatPage({ params }: PageProps<"/chats/[id]">) {
  const { id } = await params;
  const me = await requireAccount("member");
  // my_matches only returns live matches the caller is in, so this is the access check.
  const match = (await loadMatches()).find((m) => m.matchId === id);
  if (!match) notFound();

  const supabase = await userClient();
  const [messages, { data: profile }] = await Promise.all([
    loadMessages(id),
    supabase.from("profiles").select("nickname").maybeSingle<{ nickname: string }>(),
  ]);
  // Viewer-specific watermark: the viewer's nickname and a short code tied to
  // their account, so a leaked screenshot shows who took it.
  const code = createHash("sha256").update(me.userId).digest("hex").slice(0, 6);

  return (
    <Slide>
      <Chat
      matchId={id}
      myId={me.userId}
      other={{ userId: match.userId, name: match.nickname, photo: match.photo }}
      opened={match.iMove === "open"}
      watermark={`${profile?.nickname ?? "you"} · ${code}`}
      initial={messages ?? []}
      />
    </Slide>
  );
}
