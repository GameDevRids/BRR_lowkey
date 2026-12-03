"use client";

import { useEffect } from "react";
import { Logo } from "./logo";

/**
 * The first-open intro: the logo draws itself, then the cover fades away (pure
 * CSS, so it always clears). The root layout shows it only until the session
 * cookie set here exists, so it plays once per browser session.
 */
export function Intro() {
  useEffect(() => {
    document.cookie = `lk-intro=1; path=/; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  }, []);
  return (
    <div className="intro fixed inset-0 z-[65] grid place-content-center justify-items-center gap-3 bg-bg" aria-hidden="true">
      <Logo size={96} draw />
      <span className="disp grad-text text-3xl">lowkey</span>
    </div>
  );
}
