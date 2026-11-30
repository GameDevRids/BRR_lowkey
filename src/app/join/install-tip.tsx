"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

type InstallPrompt = Event & { prompt: () => Promise<void> };

const KEY = "lk_install_tip_dismissed"; // a UI preference only, no personal data
const VISITS = "lk_visits"; // how many separate visits, to offer install from the 2nd one

// Count this visit once per browser session (when this file first loads).
if (typeof window !== "undefined") {
  try {
    if (!sessionStorage.getItem(VISITS)) {
      sessionStorage.setItem(VISITS, "1");
      localStorage.setItem(VISITS, String(Number(localStorage.getItem(VISITS) ?? 0) + 1));
    }
  } catch {}
}
const visits = () => {
  try {
    return Number(localStorage.getItem(VISITS) ?? 0);
  } catch {
    return 0;
  }
};
const noSubscribe = () => () => {};
const where = (): "hide" | "ios" | "other" => {
  try {
    const nav = navigator as Navigator & { standalone?: boolean };
    if (matchMedia("(display-mode: standalone)").matches || nav.standalone || localStorage.getItem(KEY)) return "hide";
    const ios = /iphone|ipad|ipod/i.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
    return ios ? "ios" : "other";
  } catch {
    return "hide"; // e.g. storage blocked: just don't nag
  }
};

/**
 * "Download the web app" tip. Android and desktop get an Install button (the
 * browser's own install prompt); iPhone gets the Share > Add to Home Screen
 * steps. Hidden once installed, after dismissing, and where install isn't offered.
 * Inside the app, pass `hasMatch`: then it only shows after a first match or
 * from the second visit, not to someone who just arrived.
 */
export function InstallTip({ hasMatch }: { hasMatch?: boolean } = {}) {
  const env = useSyncExternalStore(noSubscribe, where, () => "hide" as const);
  const returning = useSyncExternalStore(noSubscribe, () => visits() >= 2, () => false);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault(); // we show our own button instead of the browser's mini-bar
      setPrompt(e as InstallPrompt);
    };
    const onInstalled = () => setHidden(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (hidden || env === "hide" || (env === "other" && !prompt)) return null;
  if (hasMatch !== undefined && !hasMatch && !returning) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(KEY, "1");
    } catch {}
    setHidden(true);
  };

  return (
    <aside className="surface flex flex-col gap-2.5 rounded-box p-4" aria-label="Install lowkey">
      <div className="flex items-start justify-between gap-3">
        <b>Download the web app for a better experience</b>
        <button type="button" onClick={dismiss} aria-label="Dismiss install tip" className="-mt-1 -mr-1 px-2 text-xl leading-none text-mute">
          ×
        </button>
      </div>
      {env === "ios" ? (
        <p className="text-[13px] text-mute">
          In Safari, tap <b>Share</b> <span aria-hidden="true">(□↑)</span>, then <b>Add to Home Screen</b>.
        </p>
      ) : (
        <button
          type="button"
          className="btn-alt"
          onClick={async () => {
            await prompt?.prompt();
            setPrompt(null); // a prompt can only be used once
          }}
        >
          Install lowkey
        </button>
      )}
    </aside>
  );
}
