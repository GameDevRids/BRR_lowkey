import { Logo } from "@/components/logo";
import { Header, Hero, Main, Steps } from "@/components/ui";
import { EmailForm } from "./forms";

export default function JoinPage() {
  return (
    <>
      <Header right={<span className="tag">18+ students only</span>} />
      <Main>
        <Steps at={1} />
        <div className="pt-6">
          <Logo size={96} />
        </div>
        <Hero title="Crushes stay on campus.">Dating for verified students of three colleges. 18+ only.</Hero>
        <EmailForm />
      </Main>
    </>
  );
}
