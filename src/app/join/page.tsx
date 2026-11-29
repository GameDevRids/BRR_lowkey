import { Logo } from "@/components/logo";
import { Header, Hero, Main, Steps } from "@/components/ui";
import { testSignupUntil } from "@/lib/test-signup";
import { istDateTime } from "@/lib/time";
import { EmailForm, PasswordForms } from "./forms";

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
        {testingUntil ? <PasswordForms /> : <EmailForm />}
      </Main>
    </>
  );
}
