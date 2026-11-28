import Link from "next/link";
import { Dock } from "@/components/dock";
import { ProfileCard } from "@/components/profile-card";
import { Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";
import { getMyProfile } from "@/lib/profile";
import { signOut } from "../join/actions";
import { ProfileEditor } from "./editor";

export default async function ProfilePage() {
  const account = await requireAccount("member");
  const { profile, photos } = await getMyProfile();
  return (
    <>
      <Header right={<Link className="tag" href="/home">Done</Link>} />
      <Main>
        <h2 className="text-[28px]">Your profile</h2>
        {profile && (
          <section aria-label="How others see you" className="flex flex-col gap-2">
            <span className="text-[13px] text-mute">How others see you</span>
            <div className="h-[480px]">
              <ProfileCard
                p={{
                  nickname: profile.nickname,
                  age: account.age,
                  college: account.college_name,
                  bio: profile.bio,
                  interests: profile.interests,
                  photoUrl: photos[0]?.url ?? null,
                }}
              />
            </div>
          </section>
        )}
        <ProfileEditor profile={profile} photos={photos} setup={false} />
        <form action={signOut}>
          <button className="btn w-full">Sign out</button>
        </form>
      </Main>
      <Dock current="/home" />
    </>
  );
}
