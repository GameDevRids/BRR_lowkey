"use client";
/* eslint-disable @next/next/no-img-element -- photos use short-lived signed URLs;
   next/image would fetch and cache them on our server, which we don't want. */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Logo } from "@/components/logo";
import { SafetySheet } from "@/components/safety-sheet";
import { Sheet } from "@/components/sheet";
import type { DeckCard } from "@/lib/deck";
import { moreCards, swipeAction } from "./actions";
import { mergeCards } from "./merge";

type College = { id: number; short_name: string };
type Person = { name: string; photo: string | null };
type Match = { them: Person; me: Person };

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
      if (r.result === "match") setMatch({ them: { name: top.nickname, photo: top.photos[0] ?? null }, me: r.me });
      else if (r.result === "liked") setToast("Like sent. You match if they like you back.");
      else if (r.result === "error") setToast(r.message);
    });
  };

  // The top card's fly-off animation, so the buttons swipe it like a finger would.
  const fly = useRef<((like: boolean) => void) | null>(null);
  const behind = useRef<HTMLDivElement>(null);
  // Bumped on each like, so the heart on the button pops again.
  const [pops, setPops] = useState(0);
  const choose = (like: boolean) => {
    if (like) setPops((n) => n + 1);
    return fly.current ? fly.current(like) : decide(like);
  };

  const pickCollege = (id: number | null) => {
    setCollege(id);
    setCards([]);
    refill(id, [], true);
  };

  return (
    <div className="deck-fit flex min-h-0 flex-1 flex-col gap-3.5">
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
          <div className="relative min-h-[220px] flex-1">
            {cards[1] ? (
              // Keyed, so each new card behind starts from the resting position.
              <div
                key={cards[1].id}
                ref={behind}
                aria-hidden="true"
                className="absolute inset-0 overflow-hidden rounded-card bg-card ring-1 ring-white/10"
                style={{ transform: "translateY(12px) scale(0.94)", opacity: 0.55 }}
              >
                {cards[1].photos[0] ? (
                  <img src={cards[1].photos[0]} alt="" draggable={false} className="size-full object-cover" />
                ) : (
                  <div className="size-full" style={{ background: "linear-gradient(#37205f,#190d2e)" }} />
                )}
              </div>
            ) : (
              <div className="absolute inset-x-3.5 top-3.5 -bottom-2 rounded-card bg-glass" aria-hidden="true" />
            )}
            <SwipeCard key={top.id} card={top} onDecide={decide} onStale={() => refill(college, [], true)} flyRef={fly} behindRef={behind} />
          </div>
          <div className="flex items-center justify-center gap-[18px] pt-1">
            <button type="button" aria-label={`Pass on ${top.nickname}`} onClick={() => choose(false)} className="btn size-[60px] rounded-full p-0">
              {ic(CROSS)}
            </button>
            <button type="button" aria-label={`Like ${top.nickname}`} onClick={() => choose(true)} className="btn-main size-[74px] rounded-full p-0">
              <span key={pops} className={pops ? "heart-pop" : ""}>
                {ic(HEART)}
              </span>
            </button>
            <button type="button" aria-label={`Report ${top.nickname}`} onClick={() => setReporting(top)} className="btn size-[60px] rounded-full p-0">
              {ic(FLAG)}
            </button>
          </div>
        </>
      ) : loading ? (
        <div className="skeleton skeleton-block min-h-[220px] flex-1 rounded-card" role="status" aria-label="Finding people" />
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
          {/* Both cards slide in and meet, light blooms where they touch, hearts
              burst out and the logo draws itself; then the words and buttons rise. */}
          <div className="relative mt-3 flex h-48 w-full items-center justify-center">
            <span
              aria-hidden="true"
              className="light-burst absolute size-56 rounded-full"
              style={{ background: "radial-gradient(circle, rgb(255 255 255 / 0.55), rgb(182 108 255 / 0.25) 40%, transparent 70%)" }}
            />
            <span aria-hidden="true" className="burst absolute inset-0 grid place-items-center">
              {BURST.map(([x, y, r, d], i) => (
                <i key={i} className="absolute text-coral not-italic" style={{ "--x": `${x}px`, "--y": `${y}px`, "--r": `${r}deg`, "--d": `${d + 450}ms` } as React.CSSProperties}>
                  {ic(HEART, "size-5 fill-current")}
                </i>
              ))}
            </span>
            <MatchCard person={match.me} className="match-left translate-x-3 -rotate-8" />
            <MatchCard person={match.them} className="match-right -translate-x-3 rotate-8" />
            <span className="match-pop glass absolute -bottom-2 grid size-16 place-items-center rounded-full" style={{ "--d": "380ms" } as React.CSSProperties}>
              <span style={{ "--d": "520ms" } as React.CSSProperties} className="contents">
                <Logo size={40} draw />
              </span>
            </span>
          </div>
          <h2 id="match-h" className="match-pop mt-3 text-[38px]" style={{ "--d": "700ms" } as React.CSSProperties}>
            It&apos;s a <span className="grad-text">match</span>
          </h2>
          <p className="rise text-mute" style={{ "--d": "850ms" } as React.CSSProperties}>
            You and {match.them.name} like each other. Either of you can say hi first.
          </p>
          <Link href="/chats" className="rise btn-main w-full" style={{ "--d": "1000ms" } as React.CSSProperties}>
            Say hi
          </Link>
          <button type="button" className="rise btn-ghost w-full" style={{ "--d": "1080ms" } as React.CSSProperties} onClick={() => setMatch(null)} autoFocus>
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

/** One of the two cards in the match moment: a photo, or the first letter. */
function MatchCard({ person, className }: { person: Person; className: string }) {
  return (
    <span className={`relative h-[150px] w-[112px] flex-none overflow-hidden rounded-[22px] shadow-[0_18px_40px_rgb(0_0_0/0.5)] ring-2 ring-white/75 ${className}`}>
      {person.photo ? (
        <img src={person.photo} alt="" className="size-full object-cover" />
      ) : (
        <span className="disp grid size-full place-items-center text-5xl text-plum" style={{ background: "var(--grad)" }}>
          {person.name.slice(0, 1).toUpperCase()}
        </span>
      )}
    </span>
  );
}

function SwipeCard({
  card,
  onDecide,
  onStale,
  flyRef,
  behindRef,
}: {
  card: DeckCard;
  onDecide: (like: boolean) => void;
  onStale: () => void;
  flyRef: { current: ((like: boolean) => void) | null };
  behindRef: { current: HTMLDivElement | null };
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
    el.style.transition = spring && !reduce ? "transform var(--dur-slow) var(--ease-spring)" : "none";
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
    lift(Math.min(Math.abs(x) / SWIPE_AT, 1), spring && !reduce);
  };
  // The card behind grows towards full size as this one is dragged away (0 to 1).
  const lift = (p: number, spring: boolean) => {
    const b = behindRef.current;
    if (!b) return;
    b.style.transition = spring ? "transform var(--dur-slow) var(--ease-spring), opacity var(--dur-slow) ease-out" : "none";
    b.style.transform = `translateY(${12 * (1 - p)}px) scale(${0.94 + 0.06 * p})`;
    b.style.opacity = String(0.55 + 0.45 * p);
  };

  // Throw the card off the side it was swiped to, then decide (transform and opacity only).
  const flying = useRef(false);
  const fly = (like: boolean) => {
    if (flying.current) return;
    flying.current = true;
    const el = ref.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return onDecide(like);
    const x = (like ? 1 : -1) * window.innerWidth * 1.2;
    el.style.transition = "transform var(--dur-base) var(--ease-leave), opacity var(--dur-base) ease-in";
    el.style.transform = `translateX(${x}px) rotate(${x / 18}deg)`;
    el.style.opacity = "0";
    lift(1, true);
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
      className="card-rise absolute inset-0 cursor-grab touch-none overflow-hidden rounded-card bg-card shadow-[0_24px_60px_rgb(0_0_0/0.55),inset_0_1px_0_0_rgb(255_255_255/0.22)] ring-1 ring-white/12 select-none focus-visible:outline-2"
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
