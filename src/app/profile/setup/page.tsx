import { redirect } from "next/navigation";
import { Header, Hero, Main, Steps } from "@/components/ui";
import { requireAccount } from "@/lib/account";
import { getMyProfile } from "@/lib/profile";
import { ProfileEditor } from "../editor";

export default async function ProfileSetupPage() {
  const account = await requireAccount("setup");
  if (account.profile_complete) redirect("/home");
  const { profile, photos } = await getMyProfile();
  return (
    <>
      <Header right={<span className="tag">{account.college_name}</span>} />
      <Main>
        <Steps at={3} />
        <Hero title="Make it you.">Add a photo, a nickname and who you want to see. You can change it all later.</Hero>
        <ProfileEditor profile={profile} photos={photos} setup />
      </Main>
    </>
  );
}
