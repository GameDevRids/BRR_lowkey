import Link from "next/link";
import { Dock } from "@/components/dock";
import { Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";

export default async function HomePage() {
  const account = await requireAccount("member");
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
        <div className="box">
          <h2 className="text-[28px]">You&apos;re in.</h2>
          <p className="text-mute">
            Verified at {account.college_name}. Swiping arrives in the next phase.
          </p>
        </div>
      </Main>
      <Dock current="/home" />
    </>
  );
}
