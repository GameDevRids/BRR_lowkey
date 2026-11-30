"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

/** A drag of dy px over ms milliseconds closes the sheet: far enough, or a quick flick. */
export const dragCloses = (dy: number, ms: number) => dy > 110 || (dy > 30 && dy / Math.max(1, ms) > 0.6);

/**
 * A glass bottom sheet over a dimmed page. Drag the grab handle down (or tap
 * the dimmed area, or press Escape) to close; a short drag springs back. Only
 * transform changes while dragging. `dismissible={false}` (calls) keeps it
 * open until one of its own buttons is used.
 */
export function Sheet({
  onClose,
  label,
  labelledBy,
  children,
  className = "",
  style,
  dismissible = true,
}: {
  onClose?: () => void;
  label?: string;
  labelledBy?: string;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  dismissible?: boolean;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const start = useRef<{ y: number; t: number } | null>(null);
  const canClose = dismissible && Boolean(onClose);

  useEffect(() => {
    if (!canClose) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canClose, onClose]);

  const moveTo = (y: number, spring: boolean) => {
    const el = sheet.current;
    if (!el) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.style.transition = spring && !reduce ? "transform .32s cubic-bezier(.32,.72,0,1)" : "none";
    el.style.transform = y > 0 ? `translateY(${y}px)` : "";
  };

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col justify-end bg-black/55"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      aria-labelledby={labelledBy}
      onClick={(e) => canClose && e.target === e.currentTarget && onClose?.()}
    >
      <div ref={sheet} className={`sheet sheet-up ${className}`} style={style}>
        <div
          aria-hidden="true"
          className={`-mx-[22px] -mt-3 flex h-7 flex-none justify-center pt-3 ${canClose ? "cursor-grab touch-none" : ""}`}
          onPointerDown={(e) => {
            if (!canClose) return;
            start.current = { y: e.clientY, t: performance.now() };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => start.current && moveTo(Math.max(0, e.clientY - start.current.y), false)}
          onPointerUp={(e) => {
            const s = start.current;
            start.current = null;
            if (!s) return;
            const dy = e.clientY - s.y;
            if (dragCloses(dy, performance.now() - s.t)) {
              moveTo(window.innerHeight, true);
              setTimeout(() => onClose?.(), 200);
            } else moveTo(0, true);
          }}
          onPointerCancel={() => {
            start.current = null;
            moveTo(0, true);
          }}
        >
          <span className="h-[5px] w-[38px] rounded-full bg-white/30" />
        </div>
        {children}
      </div>
    </div>
  );
}
