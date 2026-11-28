import Link from "next/link";
import { Dock } from "@/components/dock";
import { Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";

export default async function SafetyPage() {
  await requireAccount("member");
  return (
    <>
      <Header />
      <Main>
        <h2 className="text-[28px]">Your privacy</h2>
        <div className="box">
          <h3 className="text-lg">What we collect</h3>
          <p>
            College email and date of birth to verify you. Your profile, to match you. Reports, to keep people safe. No
            contacts, no exact location, no ads.
          </p>
          <p className="text-[13px] text-mute">Reports and legally required records may be kept longer than chats.</p>
        </div>
        <div className="box">
          <h3 className="text-lg">Complaints</h3>
          <Link className="underline" href="/legal/grievance">
            Grievance officer
          </Link>
        </div>
        <p className="text-[13px] text-mute">Pause, hide from your college, export and delete arrive in the safety phase.</p>
      </Main>
      <Dock current="/safety" />
    </>
  );
}
