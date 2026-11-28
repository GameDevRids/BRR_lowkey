"use client";

import Link from "next/link";

// Styled error page. Shows only the error's digest (a hash that matches our
// server logs), never the message, which could hold personal data.
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";
  return (
    <main className="flex flex-1 flex-col justify-center gap-4 px-6 py-10 text-center">
      <h1 className="text-[40px]">Something went wrong.</h1>
      <p className="text-mute">Try again. If it keeps happening, contact our grievance officer{digest ? ` and quote ${digest}` : ""}.</p>
      <button type="button" className="btn-main" onClick={() => retry()}>
        Try again
      </button>
      <Link className="btn" href="/">
        Go home
      </Link>
    </main>
  );
}
