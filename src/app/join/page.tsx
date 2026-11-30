import type { Metadata } from "next";
import { Logo } from "@/components/logo";
import { Header, Hero, Main, Steps } from "@/components/ui";
import { testSignupUntil } from "@/lib/test-signup";
import { istDateTime } from "@/lib/time";
import { EmailForm, PasswordForms } from "./forms";
import { InstallTip } from "./install-tip";

export async function generateMetadata(): Promise<Metadata> {
  return (await testSignupUntil())
    ? { title: "lowkey · Testing mode", description: "Help test lowkey: create an account with any email. 18+ only." }
    : {};
}

export default async function JoinPage() {
  const testingUntil = await testSignupUntil();
  return (
    <>
      <Header right={<span className="tag">{testingUntil ? "Testing mode" : "18+ students only"}</span>} />
      <Main>
        <Steps at={1} />
        <div className="pt-6">
          <Logo size={96} />
        </div>
        {testingUntil ? (
          <Hero title="Help us test lowkey.">
            Testing mode: any email works until {istDateTime(testingUntil)}. You must be 18 or over. Test accounts are deleted before launch.
          </Hero>
        ) : (
          <Hero title="Crushes stay on campus.">Dating for verified students of three colleges. 18+ only.</Hero>
        )}
        <div className="box">{testingUntil ? <PasswordForms /> : <EmailForm />}</div>
        <InstallTip />
      </Main>
    </>
  );
}
