"use client";

import "./globals.css";

// Replaces the root layout when it fails. Uses the stylesheet, not inline
// <style>, so it works under our strict Content Security Policy.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <div className="app-frame">
          <main className="flex flex-1 flex-col justify-center gap-4 px-6 py-10 text-center">
            <h1 className="text-[40px]">lowkey couldn&apos;t load.</h1>
            <p className="text-mute">Check your connection and try again.</p>
            <button type="button" className="btn-main" onClick={() => retry()}>
              Try again
            </button>
          </main>
        </div>
      </body>
    </html>
  );
}
