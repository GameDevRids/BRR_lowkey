"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

type InstallPrompt = Event & { prompt: () => Promise<void> };

const KEY = "lk_install_tip_dismissed"; // a UI preference only, no personal data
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
 */
export function InstallTip() {
  const env = useSyncExternalStore(noSubscribe, where, () => "hide" as const);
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
  const dismiss = () => {
    try {
      localStorage.setItem(KEY, "1");
    } catch {}
    setHidden(true);
  };

  return (
    <aside className="glass flex flex-col gap-2.5 rounded-box p-4" aria-label="Install lowkey">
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
