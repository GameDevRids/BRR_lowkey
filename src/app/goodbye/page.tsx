import { Header, Hero, Main } from "@/components/ui";
import { signOut } from "../join/actions";

export default function GoodbyePage() {
  return (
    <>
      <Header />
      <Main>
        <Hero title="This account can't be used.">
          It may have been closed or removed for breaking the community rules. If you think this is a mistake, contact our
          grievance officer.
        </Hero>
        <form action={signOut}>
          <button className="btn-main w-full">Sign out</button>
        </form>
      </Main>
    </>
  );
}
