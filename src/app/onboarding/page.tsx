import { Header, Main } from "@/components/ui";
import { requireStatus } from "@/lib/account";
import { OnboardingForm } from "./form";

export default async function OnboardingPage() {
  const account = await requireStatus("pending");
  return (
    <>
      <Header />
      <Main>
        <OnboardingForm college={account.college_name} />
      </Main>
    </>
  );
}
