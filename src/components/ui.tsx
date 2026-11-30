import type { ReactNode } from "react";
import { Logo } from "./logo";

export function Header({ right }: { right?: ReactNode }) {
  return (
    // A translucent bar that stays at the top (below the notch on installed apps).
    <header className="bar sticky top-0 z-30 flex items-center justify-between px-5 pb-2.5">
      <span className="flex items-center gap-2">
        <Logo size={30} />
        <span className="disp grad-text text-2xl">lowkey</span>
      </span>
      {right}
    </header>
  );
}

export function Hero({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="pt-7 pb-2">
      <h1 className="text-[44px]">{title}</h1>
      {children ? <p className="mt-3 text-mute">{children}</p> : null}
    </div>
  );
}

/** The three-segment progress bar from the join flow. */
export function Steps({ at, of = 3 }: { at: number; of?: number }) {
  return (
    <div className="flex flex-none gap-1.5" aria-label={`Step ${at} of ${of}`}>
      {Array.from({ length: of }, (_, i) => (
        <i
          key={i}
          className="h-1 flex-1 rounded-full"
          style={{ background: i < at ? "var(--grad)" : "var(--color-line)" }}
        />
      ))}
    </div>
  );
}

export function Main({ children }: { children: ReactNode }) {
  return <main className="flex min-h-0 flex-1 flex-col gap-3.5 px-4 pt-2 pb-4">{children}</main>;
}

export function ErrorText({ children }: { children?: string }) {
  return (
    <p className="min-h-[1em] font-semibold text-danger" role="alert">
      {children}
    </p>
  );
}

/** A friendly empty screen: a glowing icon (an SVG path on a 24 grid), a title, then text and actions. */
export function EmptyState({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return (
    <div className="box rise items-center py-8 text-center">
      <span className="grid size-16 place-items-center rounded-full text-white shadow-[var(--glow-primary)]" style={{ background: "var(--grad-primary)" }}>
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-7 fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]">
          <path d={icon} />
        </svg>
      </span>
      <h2 className="mt-1 text-[24px]">{title}</h2>
      {children}
    </div>
  );
}
