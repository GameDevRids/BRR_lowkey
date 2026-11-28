import { readFile } from "node:fs/promises";
import { join } from "node:path";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Header, Main } from "@/components/ui";
import { Markdown } from "@/lib/markdown";

// The drafts live in docs/legal so lawyers can edit plain Markdown.
const DOCS: Record<string, string> = {
  privacy: "PRIVACY.md",
  terms: "TERMS.md",
  rules: "COMMUNITY_RULES.md",
};

export default async function LegalPage({ params }: PageProps<"/legal/[doc]">) {
  const { doc } = await params;
  const file = DOCS[doc];
  if (!file) notFound();
  const source = await readFile(join(process.cwd(), "docs", "legal", file), "utf8");
  return (
    <>
      <Header />
      <Main>
        <span className="tag self-start">Draft, not final</span>
        <Markdown source={source} />
        <Link className="btn" href="/">
          Back
        </Link>
      </Main>
    </>
  );
}
