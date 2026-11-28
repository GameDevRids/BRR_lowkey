import { Header, Hero, Main, Steps } from "@/components/ui";
import { EmailForm } from "./forms";

export default function JoinPage() {
  return (
    <>
      <Header right={<span className="tag">18+ students only</span>} />
      <Main>
        <Steps at={1} />
        <Hero title="Crushes stay on campus.">Dating for verified students of three colleges. 18+ only.</Hero>
        <EmailForm />
      </Main>
    </>
  );
}
