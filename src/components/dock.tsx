import Link from "next/link";

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[22px] fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]">
    <path d={d} />
  </svg>
);

const TABS = [
  { href: "/home", label: "Swipe", d: "M12 20s-8-4.8-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6.2-8 11-8 11z" },
  { href: "/chats", label: "Chats", d: "M4 5h16v11H9l-5 4z" },
  { href: "/games", label: "Games", d: "M7 8h10a5 5 0 0 1 0 10l-3-3h-4l-3 3A5 5 0 0 1 7 8zM8 11v3M6.5 12.5h3M16 12h.01" },
  { href: "/safety", label: "Safety", d: "M12 3l8 3v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z" },
] as const;

/** The floating glass dock from the reference. */
export function Dock({ current }: { current?: (typeof TABS)[number]["href"] }) {
  return (
    <nav className="glass sticky bottom-3.5 mx-3.5 mb-3.5 flex rounded-[30px] p-1.5">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.href === current ? "page" : undefined}
          className={`flex flex-1 flex-col items-center gap-0.5 rounded-3xl px-0.5 py-[7px] text-[11px] ${
            t.href === current ? "bg-white/15 text-white" : "text-mute"
          }`}
        >
          {icon(t.d)}
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
