"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { guessLie, playThisOrThat, playTwoTruths, type GameResult } from "../actions";
import { GAME_NAMES } from "../start";

export type GameState = {
  id: string;
  match_id: string;
  kind: keyof typeof GAME_NAMES;
  prompts: [string, string][];
  mine: { answers: number[] | null; statements: string[] | null; lie: number | null; guess: number | null };
  theirs: { done?: boolean; answers?: number[] | null; wrote?: boolean; statements?: string[] | null; lie?: number | null; guess?: number | null };
};

/** Plays one game. While waiting for the other person it refreshes every few seconds. */
export function Play({ state, name }: { state: GameState; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const { mine, theirs } = state;
  const finished =
    state.kind === "this_or_that" ? Boolean(mine.answers && theirs.answers) : mine.guess !== null && theirs.guess !== null && theirs.guess !== undefined;

  useEffect(() => {
    if (finished) return;
    const t = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(t);
  }, [finished, router]);

  const act = (fn: () => Promise<GameResult>) =>
    start(async () => {
      const r = await fn();
      setError(r.ok ? "" : r.error);
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-4">
      <Link href={`/chats/${state.match_id}`} className="text-[13px] text-mute underline">
        Back to chat with {name}
      </Link>
      <h2 className="text-[28px]">{GAME_NAMES[state.kind]}</h2>
      {state.kind === "this_or_that" ? (
        <ThisOrThat state={state} name={name} pending={pending} onSubmit={(a) => act(() => playThisOrThat(state.id, a))} />
      ) : (
        <TwoTruths
          state={state}
          name={name}
          pending={pending}
          onWrite={(s, lie) => act(() => playTwoTruths(state.id, s, lie))}
          onGuess={(n) => act(() => guessLie(state.id, n))}
        />
      )}
      {error ? (
        <p role="alert" className="font-semibold text-danger">
          {error}
        </p>
      ) : null}
      <p className="text-[13px] text-mute">Only you and {name} can see this game. It disappears with your chat after 24 hours.</p>
    </div>
  );
}

/** Waiting for the other person. The ring empties until the next automatic check (every 4 seconds). */
const Waiting = ({ name }: { name: string }) => (
  <p className="box flex-row items-center text-mute" aria-live="polite">
    <svg viewBox="0 0 24 24" aria-hidden="true" className="countdown size-6 flex-none -rotate-90 fill-none stroke-[3]">
      <circle cx="12" cy="12" r="9" className="stroke-white/12" />
      <circle cx="12" cy="12" r="9" pathLength={1} className="stroke-[#8b7cf6] [stroke-linecap:round]" />
    </svg>
    Waiting for {name}… this updates by itself.
  </p>
);
/** Staggers the flip of each revealed answer. */
const flip = (i: number) => ({ "--d": `${i * 120}ms` }) as React.CSSProperties;

function ThisOrThat({ state, name, pending, onSubmit }: { state: GameState; name: string; pending: boolean; onSubmit: (a: number[]) => void }) {
  const [picks, setPicks] = useState<(number | undefined)[]>(() => state.prompts.map(() => undefined));
  const mine = state.mine.answers;
  const theirs = state.theirs.answers;

  if (!mine) {
    return (
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(picks as number[]);
        }}
      >
        <p className="text-mute">Pick one from each pair. {name} won&apos;t see your picks until they&apos;ve picked too.</p>
        {state.prompts.map((pair, i) => (
          <fieldset key={i} className="flex gap-2">
            <legend className="sr-only">Question {i + 1}</legend>
            {pair.map((option, side) => (
              <button
                key={option}
                type="button"
                aria-pressed={picks[i] === side}
                onClick={() => setPicks((p) => p.map((v, j) => (j === i ? side : v)))}
                className="btn flex-1 pill"
              >
                {option}
              </button>
            ))}
          </fieldset>
        ))}
        <button className="btn-main" aria-busy={pending} disabled={pending || picks.some((p) => p === undefined)}>
          {pending ? "Saving…" : "Lock in my picks"}
        </button>
      </form>
    );
  }
  if (!theirs) return <Waiting name={name} />;
  const same = mine.filter((a, i) => a === theirs[i]).length;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xl font-semibold">
        You agreed on {same} of {mine.length}.
      </p>
      <ul className="flex flex-col gap-2">
        {state.prompts.map((pair, i) => (
          <li key={i} style={flip(i)} className="flip-in surface flex items-center justify-between gap-3 rounded-box px-4 py-3">
            <span>
              You: <b>{pair[mine[i]]}</b>
            </span>
            <span className={mine[i] === theirs[i] ? "text-cyan" : "text-mute"}>
              {name}: <b>{pair[theirs[i]]}</b>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TwoTruths({
  state,
  name,
  pending,
  onWrite,
  onGuess,
}: {
  state: GameState;
  name: string;
  pending: boolean;
  onWrite: (s: string[], lie: number) => void;
  onGuess: (n: number) => void;
}) {
  const [lines, setLines] = useState(["", "", ""]);
  const [lie, setLie] = useState<number | null>(null);
  const { mine, theirs } = state;

  if (!mine.statements) {
    return (
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (lie !== null) onWrite(lines, lie);
        }}
      >
        <p className="text-mute">Write two true things about you and one lie, then mark the lie. {name} guesses which it is.</p>
        {lines.map((line, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <label className="field">
              Statement {i + 1}
              <input
                className="input"
                value={line}
                maxLength={120}
                required
                onChange={(e) => setLines((l) => l.map((v, j) => (j === i ? e.target.value : v)))}
              />
            </label>
            <label className="flex items-center gap-2 text-[13px] text-mute">
              <input type="radio" name="lie" checked={lie === i} onChange={() => setLie(i)} required /> This one is the lie
            </label>
          </div>
        ))}
        <button className="btn-main" aria-busy={pending} disabled={pending || lie === null || lines.some((l) => !l.trim())}>
          {pending ? "Saving…" : "Lock in"}
        </button>
      </form>
    );
  }
  if (!theirs.statements) return <Waiting name={name} />;
  if (mine.guess === null) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-mute">Which of {name}&apos;s is the lie?</p>
        {theirs.statements.map((s, i) => (
          <button key={i} type="button" disabled={pending} className="btn text-left" onClick={() => onGuess(i)}>
            {s}
          </button>
        ))}
      </div>
    );
  }
  const right = theirs.lie === mine.guess;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xl font-semibold">{right ? "You spotted the lie!" : "Fooled you."}</p>
      <ul className="flex flex-col gap-2">
        {theirs.statements.map((s, i) => (
          <li key={i} style={flip(i)} className={`flip-in surface rounded-box px-4 py-3 ${i === theirs.lie ? "border-coral!" : ""}`}>
            {s} {i === theirs.lie ? <b className="text-coral"> · the lie</b> : null}
          </li>
        ))}
      </ul>
      {theirs.guess === null || theirs.guess === undefined ? (
        <Waiting name={name} />
      ) : (
        <p className="box">
          {name} {theirs.guess === mine.lie ? "spotted your lie" : "fell for your lie"}: &ldquo;{mine.statements[mine.lie ?? 0]}&rdquo;.
        </p>
      )}
    </div>
  );
}
