import { redirect } from "next/navigation";
import { Header, Hero, Main, Steps } from "@/components/ui";
import { hasPendingEmail } from "../actions";
import { CodeForm } from "../forms";

export default async function CodePage() {
  if (!(await hasPendingEmail())) redirect("/join");
  return (
    <>
      <Header />
      <Main>
        <Steps at={1} />
        <Hero title="Check your inbox.">We sent a 6-digit code to your college email. It expires soon.</Hero>
        <CodeForm />
      </Main>
    </>
  );
}
