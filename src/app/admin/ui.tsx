"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/** Live time-left label. Red when overdue, amber under an hour. */
export function Countdown({ due }: { due: string }) {
  // Starts empty and fills in after mounting, so the server and browser renders match.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  if (now === null) return <span className="chip bg-white/15">…</span>;
  const ms = Date.parse(due) - now;
  const abs = Math.abs(ms);
  const h = Math.floor(abs / 3_600_000);
  const m = Math.floor((abs % 3_600_000) / 60_000);
  const label = h >= 48 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${m}m`;
  const cls = ms < 0 ? "bg-coral text-plum" : ms < 3_600_000 ? "bg-[#ffb26b] text-plum" : "bg-white/15";
  return <span className={`chip font-semibold ${cls}`}>{ms < 0 ? `${label} overdue` : `${label} left`}</span>;
}

const LINKS = [
  ["/admin", "Queue"],
  ["/admin/orders", "Log order"],
  ["/admin/feedback", "Feedback"],
  ["/admin/audit", "Audit log"],
] as const;

export function AdminNav({ isAdmin }: { isAdmin: boolean }) {
  const path = usePathname();
  return (
    <nav className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]" aria-label="Safety console">
      {LINKS.filter(([href]) => isAdmin || href !== "/admin/audit").map(([href, label]) => (
        <Link
          key={href}
          href={href}
          aria-current={path === href ? "page" : undefined}
          className="btn shrink-0 px-[15px] py-2 text-[13px] aria-[current=page]:bg-text aria-[current=page]:text-plum"
        >
          {label}
        </Link>
      ))}
      <Link href="/home" className="btn shrink-0 px-[15px] py-2 text-[13px]">
        Exit
      </Link>
    </nav>
  );
}
