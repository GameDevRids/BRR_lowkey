"use client";

import { useState, useTransition } from "react";
import { startGame } from "./actions";

export const GAME_NAMES = { this_or_that: "This or That", two_truths: "Two Truths and a Lie" } as const;

/** The two game buttons for one match. Starting opens the game (or the one already running). */
export function StartButtons({ matchId, name }: { matchId: string; name: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {(Object.keys(GAME_NAMES) as (keyof typeof GAME_NAMES)[]).map((k) => (
          <button
            key={k}
            type="button"
            disabled={pending}
            aria-label={`Play ${GAME_NAMES[k]} with ${name}`}
            className="btn px-[15px] py-2 text-[13px]"
            onClick={() =>
              start(async () => {
                const r = await startGame(matchId, k);
                if (!r.ok) setError(r.error);
              })
            }
          >
            {GAME_NAMES[k]}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="text-[13px] font-semibold text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
