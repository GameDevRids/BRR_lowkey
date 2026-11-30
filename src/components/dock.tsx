"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[22px] fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]">
    <path d={d} />
  </svg>
);

// prefetch: the whole tab is rendered ahead of time, so switching is instant.
// Swipe only prefetches its loading shell: rendering it runs get_deck, which is
// rate limited against scraping, and every page view would spend that budget.
const TABS = [
  { href: "/home", label: "Swipe", d: "M12 20s-8-4.8-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6.2-8 11-8 11z", prefetch: null },
  { href: "/chats", label: "Chats", d: "M4 5h16v11H9l-5 4z", prefetch: true },
  { href: "/games", label: "Games", d: "M7 8h10a5 5 0 0 1 0 10l-3-3h-4l-3 3A5 5 0 0 1 7 8zM8 11v3M6.5 12.5h3M16 12h.01", prefetch: true },
  { href: "/safety", label: "Safety", d: "M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z", prefetch: true },
] as const;

/**
 * The floating glass dock. Mounted once in the root layout and shown only on
 * the four tab pages, so the active pill slides between tabs instead of
 * reappearing on every page.
 */
export function Dock() {
  return <DockBar path={usePathname()} />;
}

/** The dock for a given path (null off the tab pages). */
export function DockBar({ path }: { path: string }) {
  // Profile is reached from Swipe, so the pill stays on Swipe there.
  const at = TABS.findIndex((t) => t.href === (path === "/profile" ? "/home" : path));
  if (at < 0) return null;
  return (
    <nav aria-label="Main" className="glass sticky bottom-[max(16px,env(safe-area-inset-bottom))] z-20 mx-4 mb-[max(16px,env(safe-area-inset-bottom))] rounded-full p-1.5 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.22),0_10px_30px_rgb(0_0_0/0.45)]">
      <div className="relative flex">
        {/* The sliding "liquid" pill behind the active tab. */}
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-1/4 rounded-full bg-white/15 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.3)] transition-transform duration-500 ease-[cubic-bezier(0.34,1.4,0.64,1)] motion-reduce:transition-none"
          style={{ transform: `translateX(${at * 100}%)` }}
        />
        {TABS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            prefetch={t.prefetch}
            aria-current={t.href === path ? "page" : undefined}
            className={`relative flex flex-1 flex-col items-center gap-0.5 rounded-full px-0.5 py-[7px] text-[11px] press ${
              t.href === path ? "text-white" : "text-mute"
            }`}
          >
            {icon(t.d)}
            {t.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
