"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireSession } from "@/lib/session";

export type GameResult = { ok: true } | { ok: false; error: string };

const ERRORS: Record<string, string> = {
  gone: "This game has ended.",
  bad_input: "Check your answers and try again.",
  already: "You've already played this round.",
  not_ready: "Wait until they've written theirs.",
  no_match: "You can only play with a current match.",
  rate_limited: "That's a lot of games today. Try again tomorrow.",
};
const fail = (code: unknown): GameResult => ({ ok: false, error: ERRORS[String(code)] ?? "Something went wrong. Try again." });

const id = z.uuid();
const kind = z.enum(["this_or_that", "two_truths"]);

/** Starts a game (or opens the one already running) and goes to it. */
export async function startGame(matchId: string, gameKind: string): Promise<GameResult> {
  const p = z.object({ matchId: id, gameKind: kind }).safeParse({ matchId, gameKind });
  if (!p.success) return fail("no_match");
  const { supabase } = await requireSession();
  const { data } = await supabase.rpc("start_game", { p_match: p.data.matchId, p_kind: p.data.gameKind });
  const r = data as { result: string; game_id?: string } | null;
  if (r?.result !== "ok" || !r.game_id) return fail(r?.result);
  redirect(`/games/${r.game_id}`);
}

const result = (data: unknown): GameResult => (data === "ok" ? { ok: true } : fail(data));

export async function playThisOrThat(gameId: string, answers: number[]): Promise<GameResult> {
  const p = z.object({ g: id, a: z.array(z.union([z.literal(0), z.literal(1)])).min(1).max(10) }).safeParse({ g: gameId, a: answers });
  if (!p.success) return fail("bad_input");
  const { supabase } = await requireSession();
  const { data } = await supabase.rpc("play_this_or_that", { p_game: p.data.g, p_answers: p.data.a });
  return result(data);
}

export async function playTwoTruths(gameId: string, statements: string[], lie: number): Promise<GameResult> {
  const p = z
    .object({ g: id, s: z.array(z.string().trim().min(1).max(120)).length(3), lie: z.number().int().min(0).max(2) })
    .safeParse({ g: gameId, s: statements, lie });
  if (!p.success) return fail("bad_input");
  const { supabase } = await requireSession();
  const { data } = await supabase.rpc("play_two_truths", { p_game: p.data.g, p_statements: p.data.s, p_lie: p.data.lie });
  return result(data);
}

export async function guessLie(gameId: string, guess: number): Promise<GameResult> {
  const p = z.object({ g: id, n: z.number().int().min(0).max(2) }).safeParse({ g: gameId, n: guess });
  if (!p.success) return fail("bad_input");
  const { supabase } = await requireSession();
  const { data } = await supabase.rpc("guess_lie", { p_game: p.data.g, p_guess: p.data.n });
  return result(data);
}
