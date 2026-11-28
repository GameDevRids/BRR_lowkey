import { Dock } from "@/components/dock";
import { Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";

export default async function ChatsPage() {
  await requireAccount("member");
  return (
    <>
      <Header />
      <Main>
        <h2 className="text-[28px]">Chats</h2>
        <div className="box">
          <p>No matches yet. Chats arrive once swiping is built.</p>
        </div>
      </Main>
      <Dock current="/chats" />
    </>
  );
}
