"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { nearestTab, settled, snapTab, springStep, stretchFor, swipeAxis, type Spring } from "@/lib/tab-motion";

// The active layer draws the same icon filled, so the icon morphs outline-to-filled as the pill arrives.
const icon = (d: string, fill = "fill-none") => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`size-[22px] ${fill} stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]`}>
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

// Where a page swipe must not start: swipe cards, form fields, sheets, the dock
// itself, and anything marked data-no-tab-swipe.
const NO_SWIPE = "[data-no-tab-swipe], input, textarea, select, [contenteditable='true'], [role='dialog'], nav[aria-label='Main']";
const EDGE = 24; // px kept free for the browser's edge-back gesture

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** True if the touch began inside something that scrolls sideways (e.g. the college pills). */
function inHorizontalScroller(el: Element | null): boolean {
  for (let e = el; e && e !== document.body; e = e.parentElement) {
    const o = getComputedStyle(e).overflowX;
    if ((o === "auto" || o === "scroll") && e.scrollWidth > e.clientWidth + 1) return true;
  }
  return false;
}

/**
 * The floating glass dock. Mounted once in the root layout, so its pill
 * survives page changes. The pill glides between tabs on a spring (and
 * stretches while moving), can be dragged along the dock, and follows a
 * sideways swipe on the page. Everything moves with transform/opacity written
 * straight to the elements: no React render per frame.
 */
export function Dock() {
  const path = usePathname();
  const router = useRouter();
  // Profile is reached from Swipe, so the pill stays on Swipe there; only the
  // four tab pages themselves take page swipes.
  const at = TABS.findIndex((t) => t.href === (path === "/profile" ? "/home" : path));
  const swipeable = TABS.some((t) => t.href === path);

  const pill = useRef<HTMLSpanElement>(null);
  const actives = useRef<(HTMLSpanElement | null)[]>([]);
  const spring = useRef<Spring>({ x: Math.max(at, 0), v: 0 });
  const target = useRef(Math.max(at, 0));
  const frame = useRef(0);
  const dragging = useRef(false);
  const justDragged = useRef(false);
  // Set by a page swipe: which side the next tab should slide in from once it arrives.
  const enterFrom = useRef<"from-right" | "from-left" | null>(null);

  // Draw the pill at a position (in tabs) and fade each tab's active layer in by closeness.
  const draw = (x: number, v = 0) => {
    if (pill.current) pill.current.style.transform = `translateX(${x * 100}%) scaleX(${stretchFor(v)})`;
    actives.current.forEach((el, i) => {
      if (!el) return;
      const a = Math.max(0, 1 - Math.abs(x - i));
      el.style.opacity = String(a);
      el.style.transform = `scale(${1 + 0.06 * a})`;
    });
  };

  const glideTo = (to: number) => {
    target.current = to;
    cancelAnimationFrame(frame.current);
    if (reduced()) {
      spring.current = { x: to, v: 0 };
      return draw(to);
    }
    let last = performance.now();
    const tick = (now: number) => {
      spring.current = springStep(spring.current, target.current, Math.min(now - last, 64));
      last = now;
      if (settled(spring.current, target.current)) {
        spring.current = { x: target.current, v: 0 };
        return draw(target.current);
      }
      draw(spring.current.x, spring.current.v);
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  const go = (i: number) => {
    glideTo(i);
    if (i !== at) router.push(TABS[i].href);
  };

  // A new tab (tap, swipe, back button): glide there; put the page back in place;
  // and warm up the neighbouring tabs so the next swipe lands instantly.
  useEffect(() => {
    if (at < 0) return;
    if (!dragging.current) glideTo(at);
    const page = document.getElementById("tab-page");
    if (page && page.style.transform) {
      page.style.transition = "none";
      page.style.transform = "";
      page.style.willChange = "";
    }
    // Only now, with the new tab on screen, play its slide-in (see globals.css).
    const html = document.documentElement;
    if (enterFrom.current && !reduced()) {
      html.dataset.tabEnter = enterFrom.current;
      setTimeout(() => delete html.dataset.tabEnter, 320);
    }
    enterFrom.current = null;
    for (const n of [at - 1, at + 1]) if (TABS[n]) router.prefetch(TABS[n].href);
    return () => cancelAnimationFrame(frame.current);
    // glideTo only touches refs; re-running on its identity would restart the glide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, router]);

  // Sideways swipes on a tab page: the page and the pill follow the finger,
  // then snap to the next tab by distance or speed, or spring back.
  useEffect(() => {
    if (!swipeable || at < 0) return;
    const page = document.getElementById("tab-page");
    if (!page) return;
    let start: { x: number; y: number; id: number } | null = null;
    let axis: "x" | "y" | null = null;
    let travel = 0;
    let samples: { x: number; t: number }[] = [];
    const width = () => page.clientWidth || window.innerWidth;

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || !e.isPrimary) return; // touch and pen only
      if (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return;
      const t = e.target as Element;
      if (t.closest(NO_SWIPE) || inHorizontalScroller(t)) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      axis = null;
      travel = 0;
      samples = [{ x: e.clientX, t: e.timeStamp }];
    };
    const onMove = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!axis) axis = swipeAxis(dx, dy);
      if (axis !== "x") {
        if (axis === "y") start = null; // vertical: leave it to normal scrolling
        return;
      }
      samples.push({ x: e.clientX, t: e.timeStamp });
      if (samples.length > 5) samples.shift();
      travel = dx;
      // Rubber band past the first and last tab.
      const shown = (at === 0 && dx > 0) || (at === TABS.length - 1 && dx < 0) ? dx * 0.3 : dx;
      dragging.current = true;
      cancelAnimationFrame(frame.current);
      page.style.transition = "none";
      page.style.willChange = "transform";
      page.style.transform = `translateX(${shown}px)`;
      const pos = at - shown / width();
      spring.current = { x: pos, v: 0 };
      draw(pos);
    };
    const finish = (cancelled: boolean, e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      start = null;
      if (axis !== "x") return;
      dragging.current = false;
      const first = samples[0];
      const last = samples[samples.length - 1];
      const vx = (last.x - first.x) / Math.max(1, last.t - first.t);
      const next = cancelled ? at : snapTab(at, travel, vx, width(), TABS.length);
      page.style.transition = reduced() ? "none" : "transform .22s cubic-bezier(.32,.72,0,1)";
      if (next === at) {
        page.style.transform = "";
        page.style.willChange = "";
        return glideTo(at);
      }
      // Slide the old page out the way the finger went, then show the new tab.
      page.style.transform = `translateX(${next > at ? -width() : width()}px)`;
      enterFrom.current = next > at ? "from-right" : "from-left";
      setTimeout(() => go(next), reduced() ? 0 : 140);
    };
    const onUp = (e: PointerEvent) => finish(false, e);
    const onCancel = (e: PointerEvent) => finish(true, e);

    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
    // go/draw/glideTo only touch refs and the router.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swipeable, at]);

  if (at < 0) return null;
  return (
    <nav
      aria-label="Main"
      className="dock glass fixed inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] z-20 mx-auto h-(--dock-h) w-[calc(min(100%,430px)-32px)] touch-none rounded-full p-1.5 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.22),0_10px_30px_rgb(0_0_0/0.45)]"
      // Press and drag the pill along the dock; letting go glides to the nearest tab.
      onPointerDown={(e) => {
        const pillRect = pill.current?.getBoundingClientRect();
        if (!pillRect || e.clientX < pillRect.left || e.clientX > pillRect.right) return; // only when grabbing the pill
        const row = e.currentTarget.firstElementChild as HTMLElement;
        const tabW = row.clientWidth / TABS.length;
        const startX = e.clientX;
        const startPos = spring.current.x;
        let moved = false;
        const move = (m: PointerEvent) => {
          const dx = m.clientX - startX;
          if (!moved && Math.abs(dx) < 6) return;
          moved = true;
          dragging.current = true;
          cancelAnimationFrame(frame.current);
          const pos = Math.min(TABS.length - 0.85, Math.max(-0.15, startPos + dx / tabW));
          spring.current = { x: pos, v: 0 };
          draw(pos, 0.002);
        };
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          window.removeEventListener("pointercancel", up);
          dragging.current = false;
          if (!moved) return;
          justDragged.current = true; // swallow the click that follows a drag
          setTimeout(() => (justDragged.current = false), 0);
          go(nearestTab(spring.current.x, TABS.length));
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
      }}
      onClickCapture={(e) => {
        if (justDragged.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div className="relative flex h-full">
        {/* The liquid glass pill behind the active tab. */}
        <span
          ref={pill}
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-1/4 rounded-full bg-white/15 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.32),0_4px_14px_rgb(0_0_0/0.25)]"
          style={{ transform: `translateX(${Math.max(at, 0) * 100}%)` }}
        />
        {TABS.map((t, i) => (
          <Link
            key={t.href}
            href={t.href}
            prefetch={t.prefetch}
            aria-current={t.href === path ? "page" : undefined}
            className="press relative flex flex-1 flex-col items-center gap-0.5 rounded-full px-0.5 py-[7px] text-[11px] text-mute"
          >
            {icon(t.d)}
            {t.label}
            {/* The active look, faded in by how close the pill is (so it morphs with it). */}
            <span
              ref={(el) => {
                actives.current[i] = el;
              }}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex flex-col items-center gap-0.5 py-[7px] text-white"
              style={{ opacity: i === at ? 1 : 0 }}
            >
              {/* Games' controller has details inside, so it's only tinted, not solid. */}
              {icon(t.d, t.href === "/games" ? "fill-current/30" : "fill-current")}
              {t.label}
            </span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
