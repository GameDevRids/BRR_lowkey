"use client";
/* eslint-disable @next/next/no-img-element -- photos use short-lived signed URLs;
   next/image would fetch and cache them on our server, which we don't want. */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { SafetySheet } from "@/components/safety-sheet";
import { Sheet } from "@/components/sheet";
import type { DeckCard } from "@/lib/deck";
import { moreCards, swipeAction } from "./actions";
import { mergeCards } from "./merge";

type College = { id: number; short_name: string };
type Match = { name: string; photo?: string };

const ic = (d: string, cls = "size-7") => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`${cls} fill-none stroke-current stroke-2 [stroke-linecap:round] [stroke-linejoin:round]`}>
    <path d={d} />
  </svg>
);
const HEART = "M12 20s-8-4.8-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6.2-8 11-8 11z";
const CROSS = "M6 6l12 12M18 6L6 18";
const FLAG = "M5 21V4h12l-2 4 2 4H5";
const SWIPE_AT = 90;
// Hearts in the match burst: where each flies to (px), its spin and delay.
const BURST = Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2;
  const far = 90 + (i % 3) * 22;
  return [Math.round(Math.cos(a) * far), Math.round(Math.sin(a) * far), (i % 2 ? 1 : -1) * 30, (i % 4) * 70] as const;
});
const STALE_MS = 90_000; // signed URLs last 120s; refresh cards older than this

export function Deck({ initial, colleges }: { initial: DeckCard[]; colleges: College[] }) {
  const [cards, setCards] = useState(() => initial.map((c) => ({ ...c, at: Date.now() })));
  const [college, setCollege] = useState<number | null>(null);
  const [match, setMatch] = useState<Match | null>(null);
  const [toast, setToast] = useState("");
  const [loading, startLoading] = useTransition();
  const [, startSwipe] = useTransition();
  const [exhausted, setExhausted] = useState(initial.length === 0);
  const [reporting, setReporting] = useState<DeckCard | null>(null);

  const top = cards[0];
  // Everyone swiped this visit. A refill can be slow, or answer before the swipe
  // is saved, so its results are filtered against this and never bring them back.
  const gone = useRef(new Set<string>());
  // Only the latest refill counts (a slow one for the old college is dropped).
  const seq = useRef(0);

  const refill = useCallback(
    (forCollege: number | null, keep: typeof cards, replace = false) =>
      startLoading(async () => {
        const mine = ++seq.current;
        const keepIds = replace ? [] : keep.map((c) => c.id);
        const exclude = [...new Set([...keepIds, ...[...gone.current].slice(-10)])].slice(0, 20);
        const more = await moreCards(forCollege, exclude).catch(() => []);
        if (mine !== seq.current) return;
        const fresh = more.map((c) => ({ ...c, at: Date.now() }));
        setCards((prev) => {
          const next = mergeCards(prev, fresh, gone.current, replace);
          setExhausted(next.length === 0);
          return next;
        });
      }),
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const decide = (like: boolean) => {
    if (!top) return;
    gone.current.add(top.id);
    const rest = cards.slice(1);
    // Cards waiting too long have expired photo links: fetch fresh ones.
    const stale = rest.length > 0 && Date.now() - rest[0].at > STALE_MS;
    setCards(stale ? [] : rest);
    if (stale || rest.length < 3) refill(college, stale ? [] : rest, stale);
    startSwipe(async () => {
      const r = await swipeAction(top.id, like);
      if (r.result === "match") setMatch({ name: top.nickname, photo: top.photos[0] });
      else if (r.result === "liked") setToast("Like sent. You match if they like you back.");
      else if (r.result === "error") setToast(r.message);
    });
  };

  // The top card's fly-off animation, so the buttons swipe it like a finger would.
  const fly = useRef<((like: boolean) => void) | null>(null);
  const choose = (like: boolean) => (fly.current ? fly.current(like) : decide(like));

  const pickCollege = (id: number | null) => {
    setCollege(id);
    setCards([]);
    refill(id, [], true);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5">
      <div className="-mx-4 flex flex-none gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none]" role="group" aria-label="Filter by college">
        {[{ id: null as number | null, short_name: "All three colleges" }, ...colleges].map((c) => (
          <button
            key={c.id ?? "all"}
            type="button"
            aria-pressed={college === c.id}
            onClick={() => pickCollege(c.id)}
            className="btn shrink-0 px-[15px] py-2 text-[13px] whitespace-nowrap pill"
          >
            {c.short_name}
          </button>
        ))}
      </div>

      {top ? (
        <>
          <div className="relative min-h-[400px] flex-1">
            <div className="absolute inset-x-3.5 top-3.5 -bottom-2 rounded-card bg-glass" aria-hidden="true" />
            <SwipeCard key={top.id} card={top} onDecide={decide} onStale={() => refill(college, [], true)} flyRef={fly} />
            {cards[1]?.photos[0] ? <img src={cards[1].photos[0]} alt="" className="hidden" /> : null}
          </div>
          <div className="flex items-center justify-center gap-[18px] pt-1">
            <button type="button" aria-label={`Pass on ${top.nickname}`} onClick={() => choose(false)} className="btn size-[60px] rounded-full p-0">
              {ic(CROSS)}
            </button>
            <button type="button" aria-label={`Like ${top.nickname}`} onClick={() => choose(true)} className="btn-main size-[74px] rounded-full p-0">
              {ic(HEART)}
            </button>
            <button type="button" aria-label={`Report ${top.nickname}`} onClick={() => setReporting(top)} className="btn size-[60px] rounded-full p-0">
              {ic(FLAG)}
            </button>
          </div>
        </>
      ) : loading ? (
        <div className="skeleton skeleton-block min-h-[400px] flex-1 rounded-card" role="status" aria-label="Finding people" />
      ) : exhausted ? (
        <div className="box rise items-center py-8 text-center">
          <span className="grid size-16 place-items-center rounded-full text-white shadow-[var(--glow-primary)]" style={{ background: "var(--grad-primary)" }}>
            {ic(HEART)}
          </span>
          <h2 className="mt-1 text-[26px]">You&apos;ve seen everyone</h2>
          <p className="text-mute">Try another college, or check back later. People you passed come back after 30 days.</p>
        </div>
      ) : null}

      {reporting && (
        <SafetySheet
          targetId={reporting.id}
          name={reporting.nickname}
          startOnReport
          onClose={() => setReporting(null)}
          onDone={(message) => {
            gone.current.add(reporting.id);
            setCards((prev) => prev.filter((c) => c.id !== reporting.id));
            setToast(message);
          }}
        />
      )}

      {match && (
        <Sheet onClose={() => setMatch(null)} labelledBy="match-h" className="items-center overflow-hidden text-center">
          {/* A glowing halo, the photo with a heart badge, and hearts bursting out. */}
          <div className="relative mt-2 grid size-36 place-items-center">
            <span aria-hidden="true" className="match-glow absolute inset-0 rounded-full opacity-90 blur-2xl" style={{ background: "var(--grad)" }} />
            <span aria-hidden="true" className="burst absolute inset-0 grid place-items-center">
              {BURST.map(([x, y, r, d], i) => (
                <i key={i} className="absolute text-coral not-italic" style={{ "--x": `${x}px`, "--y": `${y}px`, "--r": `${r}deg`, "--d": `${d}ms` } as React.CSSProperties}>
                  {ic(HEART, "size-5 fill-current")}
                </i>
              ))}
            </span>
            {match.photo ? (
              <img src={match.photo} alt="" className="match-pop relative size-32 rounded-full object-cover ring-4 ring-white/80" />
            ) : (
              <span className="match-pop disp relative grid size-32 place-items-center rounded-full text-5xl text-plum ring-4 ring-white/80" style={{ background: "var(--grad)" }}>
                {match.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="match-pop absolute right-1 bottom-1 grid size-11 place-items-center rounded-full text-white shadow-[var(--glow-primary)]" style={{ background: "var(--grad-primary)" }} aria-hidden="true">
              {ic(HEART, "size-5 fill-current")}
            </span>
          </div>
          <h2 id="match-h" className="match-pop text-[38px]">
            It&apos;s a <span className="grad-text">match</span>
          </h2>
          <p className="text-mute">You and {match.name} like each other. Either of you can say hi first.</p>
          <Link href="/chats" className="btn-main w-full">
            Say hi
          </Link>
          <button type="button" className="btn-ghost w-full" onClick={() => setMatch(null)} autoFocus>
            Keep swiping
          </button>
        </Sheet>
      )}

      {toast ? (
        <div role="status" className="toast">
          {toast}
        </div>
      ) : null}
    </div>
  );
}

function SwipeCard({
  card,
  onDecide,
  onStale,
  flyRef,
}: {
  card: DeckCard;
  onDecide: (like: boolean) => void;
  onStale: () => void;
  flyRef: { current: ((like: boolean) => void) | null };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const like = useRef<HTMLSpanElement>(null);
  const shine = useRef<HTMLSpanElement>(null);
  const pass = useRef<HTMLSpanElement>(null);
  const start = useRef<number | null>(null);
  const [photo, setPhoto] = useState(0);

  // Dragging writes styles straight to the elements: no React re-render per
  // pointer move, and only transform and opacity change (both GPU-composited).
  const moveTo = (x: number, spring: boolean) => {
    const el = ref.current;
    if (!el) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.style.transition = spring && !reduce ? "transform .35s cubic-bezier(.2,1.4,.4,1)" : "none";
    // Tilts in 3D towards the side it's dragged, catching the light as it turns.
    el.style.transform = x ? `perspective(900px) translateX(${x}px) rotate(${x / 20}deg) rotateY(${Math.max(-14, Math.min(14, x / 12))}deg)` : "";
    if (shine.current) {
      shine.current.style.transition = el.style.transition.replace("transform", "opacity");
      shine.current.style.opacity = String(Math.min(Math.abs(x) / 160, 0.7));
      shine.current.style.backgroundPosition = x > 0 ? "0% 50%" : "100% 50%";
    }
    el.style.willChange = spring ? "" : "transform";
    if (like.current) like.current.style.opacity = String(Math.max(0, x / SWIPE_AT));
    if (pass.current) pass.current.style.opacity = String(Math.max(0, -x / SWIPE_AT));
  };

  // Throw the card off the side it was swiped to, then decide (transform and opacity only).
  const flying = useRef(false);
  const fly = (like: boolean) => {
    if (flying.current) return;
    flying.current = true;
    const el = ref.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return onDecide(like);
    const x = (like ? 1 : -1) * window.innerWidth * 1.2;
    el.style.transition = "transform .28s cubic-bezier(.4,0,.7,.2), opacity .28s ease-in";
    el.style.transform = `translateX(${x}px) rotate(${x / 18}deg)`;
    el.style.opacity = "0";
    setTimeout(() => onDecide(like), 230);
  };
  useEffect(() => {
    flyRef.current = fly;
    return () => {
      flyRef.current = null;
    };
  });

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") fly(false);
    if (e.key === "ArrowRight") fly(true);
  };

  return (
    <div
      ref={ref}
      tabIndex={0}
      // The card's own drag decides like/pass; it must never switch tabs.
      data-no-tab-swipe
      onKeyDown={onKey}
      aria-label={`${card.nickname}, ${card.age}. Left arrow passes, right arrow likes.`}
      className="absolute inset-0 cursor-grab touch-none overflow-hidden rounded-card bg-card shadow-[0_24px_60px_rgb(0_0_0/0.55),inset_0_1px_0_0_rgb(255_255_255/0.22)] ring-1 ring-white/12 select-none focus-visible:outline-2"
      onPointerDown={(e) => {
        start.current = e.clientX;
        moveTo(0, false);
        ref.current?.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (start.current !== null) moveTo(e.clientX - start.current, false);
      }}
      onPointerUp={(e) => {
        if (start.current === null) return;
        const moved = e.clientX - start.current;
        start.current = null;
        if (Math.abs(moved) > SWIPE_AT) return fly(moved > 0);
        moveTo(0, true);
        // A tap (not a drag) flips through photos: right half next, left half back.
        if (Math.abs(moved) < 8 && card.photos.length > 1) {
          const rect = ref.current!.getBoundingClientRect();
          setPhoto((p) => (e.clientX > rect.left + rect.width / 2 ? Math.min(p + 1, card.photos.length - 1) : Math.max(p - 1, 0)));
        }
      }}
      onPointerCancel={() => {
        start.current = null;
        moveTo(0, true);
      }}
    >
      {card.photos[photo] ? (
        <img src={card.photos[photo]} alt="" draggable={false} onError={onStale} className="absolute inset-0 size-full object-cover" />
      ) : (
        <div className="absolute inset-0 grid place-items-center text-[160px] font-bold text-white/85" style={{ background: "linear-gradient(#37205f,#190d2e)" }}>
          {card.nickname.slice(0, 1).toUpperCase()}
        </div>
      )}
      {card.photos.length > 1 && (
        <div className="absolute inset-x-4 top-3 flex gap-1" aria-hidden="true">
          {card.photos.map((_, i) => (
            <i key={i} className={`h-1 flex-1 rounded-full ${i === photo ? "bg-white" : "bg-white/35"}`} />
          ))}
        </div>
      )}
      <span
        ref={shine}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[5] bg-[length:200%_100%] opacity-0 mix-blend-soft-light"
        style={{ backgroundImage: "linear-gradient(105deg, transparent 20%, rgb(255 255 255 / 0.7) 50%, transparent 80%)" }}
      />
      <span ref={like} className="disp absolute top-7 left-5 z-10 -rotate-10 rounded-full bg-cyan px-[22px] py-2 text-2xl text-plum" style={{ opacity: 0 }}>
        Like
      </span>
      <span ref={pass} className="disp absolute top-7 right-5 z-10 rotate-10 rounded-full bg-white px-[22px] py-2 text-2xl text-plum" style={{ opacity: 0 }}>
        Pass
      </span>
      <div className="absolute inset-x-2.5 bottom-2.5 flex flex-col gap-2 rounded-box border border-white/15 bg-[rgb(10_9_16/0.74)] p-[18px] shadow-[inset_0_1px_0_0_rgb(255_255_255/0.2)]">
        <h2 className="text-[32px]">
          {card.nickname}, {card.age}
        </h2>
        <div className="text-[13px] text-mute">{card.college}, verified student</div>
        {card.bio ? <p className="line-clamp-3 whitespace-pre-line">{card.bio}</p> : null}
        {card.interests.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {card.interests.map((t) => (
              <span key={t} className="chip">
                {t}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
