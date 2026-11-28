import { Dock } from "@/components/dock";
import { Header, Main } from "@/components/ui";
import { requireStatus } from "@/lib/account";
import { signOut } from "../join/actions";

export default async function HomePage() {
  const account = await requireStatus("active");
  return (
    <>
      <Header right={<span className="tag">{account.college_name}</span>} />
      <Main>
        <div className="box">
          <h2 className="text-[28px]">You&apos;re in.</h2>
          <p className="text-mute">
            Your college email is verified. Next you&apos;ll set up your profile, then start swiping.
          </p>
        </div>
        <form action={signOut}>
          <button className="btn w-full">Sign out</button>
        </form>
      </Main>
      <Dock current="/home" />
    </>
  );
}
