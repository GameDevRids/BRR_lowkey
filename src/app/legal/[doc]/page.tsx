import Link from "next/link";
import { notFound } from "next/navigation";
import { Header, Main } from "@/components/ui";

// Placeholders until the draft Terms, Privacy Policy, Community Rules and
// grievance page are written in the hardening phase.
const DOCS: Record<string, { title: string; body: string }> = {
  privacy: {
    title: "Privacy notice (draft)",
    body: "We use your college email and date of birth to verify you, and your profile to show you matches. Reports are kept to keep people safe. No contacts, no exact location, no ads. The full notice is being drafted and will be reviewed by a lawyer before launch.",
  },
  rules: {
    title: "Community rules (draft)",
    body: "No harassment, no fake profiles, no sharing anyone's chats or photos. The full rules are being drafted.",
  },
  terms: { title: "Terms of use (draft)", body: "The terms are being drafted and will be reviewed by a lawyer before launch." },
  grievance: {
    title: "Grievance officer",
    body: "A grievance officer will be appointed before launch. Their name and contact details will appear here.",
  },
};

export default async function LegalPage({ params }: PageProps<"/legal/[doc]">) {
  const { doc } = await params;
  const page = DOCS[doc];
  if (!page) notFound();
  return (
    <>
      <Header />
      <Main>
        <div className="box">
          <span className="tag self-start">Draft, not final</span>
          <h2 className="text-[28px]">{page.title}</h2>
          <p className="text-mute">{page.body}</p>
        </div>
        <Link className="btn" href="/">
          Back
        </Link>
      </Main>
    </>
  );
}
