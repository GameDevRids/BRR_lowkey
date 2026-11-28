"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { loadDeck, type DeckCard } from "@/lib/deck";
import { userClient } from "@/lib/supabase/server";

async function requireUser() {
  const supabase = await userClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/join");
  return supabase;
}

const swipeSchema = z.object({ target: z.uuid(), like: z.boolean() });

export type SwipeResult =
  | { result: "liked" | "passed" | "already" | "not_visible" }
  | { result: "match"; matchId: string; iMove: "me" | "them" | "either" }
  | { result: "error"; message: string };

export async function swipeAction(target: string, like: boolean): Promise<SwipeResult> {
  const parsed = swipeSchema.safeParse({ target, like });
  if (!parsed.success) return { result: "error", message: "Something went wrong." };
  const supabase = await requireUser();
  const { data, error } = await supabase.rpc("swipe", { p_target: parsed.data.target, p_like: parsed.data.like });
  if (error || !data) return { result: "error", message: "Something went wrong. Try again." };
  const r = data as { result: string; match_id?: string; i_move?: "me" | "them" | "either" };
  if (r.result === "match" && r.match_id) return { result: "match", matchId: r.match_id, iMove: r.i_move ?? "either" };
  if (r.result === "rate_limited") return { result: "error", message: "You've swiped a lot today. Take a break and come back later." };
  if (r.result === "not_member") redirect("/");
  return { result: r.result as "liked" | "passed" | "already" | "not_visible" };
}

const moreSchema = z.object({
  college: z.number().int().min(1).max(32767).nullable(),
  exclude: z.array(z.uuid()).max(20),
});

export async function moreCards(college: number | null, exclude: string[]): Promise<DeckCard[]> {
  const parsed = moreSchema.safeParse({ college, exclude });
  if (!parsed.success) return [];
  await requireUser();
  return loadDeck(parsed.data.college, parsed.data.exclude);
}
