import { Header, Main } from "@/components/ui";
import { requireAccount } from "@/lib/account";
import { OnboardingForm } from "./form";

export default async function OnboardingPage() {
  const account = await requireAccount("pending");
  return (
    <>
      <Header />
      <Main>
        <OnboardingForm college={account.college_name} isTest={account.is_test} />
      </Main>
    </>
  );
}
