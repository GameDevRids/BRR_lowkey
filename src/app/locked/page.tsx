import Link from "next/link";
import { Header, Hero, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";
import { signOut } from "../join/actions";

export default async function LockedPage() {
  await requireAccount("age_locked");
  return (
    <>
      <Header />
      <Main>
        <Hero title="You can't join yet.">
          lowkey is only for people 18 and over. Your account is locked, and we didn&apos;t keep the date you entered.
        </Hero>
        <div className="box">
          <p>
            If you are 18 or over and made a mistake, contact our grievance officer. We will check your age another way
            before unlocking your account.
          </p>
          <Link className="btn-alt" href="/legal/grievance">
            Contact us
          </Link>
        </div>
        <form action={signOut}>
          <button className="btn w-full">Sign out</button>
        </form>
      </Main>
    </>
  );
}
