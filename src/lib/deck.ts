import "server-only";
import { signPhotoPaths } from "@/lib/photos";
import { userClient } from "@/lib/supabase/server";

export type DeckCard = {
  id: string;
  nickname: string;
  age: number;
  collegeId: number;
  college: string;
  bio: string;
  interests: string[];
  photos: string[]; // signed URLs, valid ~2 minutes
};

type DeckRow = {
  user_id: string;
  nickname: string;
  age: number;
  college_id: number;
  college_name: string;
  bio: string;
  interests: string[];
  photo_paths: string[];
};

/** Next cards for the signed-in user. The database decides who is visible. */
export async function loadDeck(college: number | null, exclude: string[], limit = 5): Promise<DeckCard[]> {
  const supabase = await userClient();
  const { data, error } = await supabase.rpc("get_deck", { p_college: college, p_exclude: exclude, p_limit: limit });
  if (error || !data) return [];
  const rows = data as DeckRow[];
  const urls = await signPhotoPaths(rows.flatMap((r) => r.photo_paths));
  return rows.map((r) => ({
    id: r.user_id,
    nickname: r.nickname,
    age: r.age,
    collegeId: r.college_id,
    college: r.college_name,
    bio: r.bio,
    interests: r.interests,
    photos: r.photo_paths.flatMap((p) => (urls.has(p) ? [urls.get(p)!] : [])),
  }));
}

export type MatchItem = {
  matchId: string;
  userId: string;
  nickname: string;
  age: number;
  college: string;
  photo: string | null;
  iMove: "me" | "them" | "either" | "open";
  deadline: string | null;
};

type MatchRow = {
  match_id: string;
  user_id: string;
  nickname: string;
  age: number;
  college_name: string;
  photo_path: string | null;
  i_move: MatchItem["iMove"];
  opener_deadline: string | null;
};

export async function loadMatches(): Promise<MatchItem[]> {
  const supabase = await userClient();
  const { data, error } = await supabase.rpc("my_matches");
  if (error || !data) return [];
  const rows = data as MatchRow[];
  const urls = await signPhotoPaths(rows.flatMap((r) => (r.photo_path ? [r.photo_path] : [])));
  return rows.map((r) => ({
    matchId: r.match_id,
    userId: r.user_id,
    nickname: r.nickname,
    age: r.age,
    college: r.college_name,
    photo: r.photo_path ? (urls.get(r.photo_path) ?? null) : null,
    iMove: r.i_move,
    deadline: r.opener_deadline,
  }));
}

/** Plain-language first-move rule for a match. */
export function moveRule(iMove: MatchItem["iMove"], name: string, deadline: string | null, now = Date.now()): string {
  const hours = deadline ? Math.max(0, Math.ceil((Date.parse(deadline) - now) / 3_600_000)) : null;
  const left = hours === null ? "" : hours <= 1 ? " Less than an hour left." : ` ${hours} hours left.`;
  switch (iMove) {
    case "me":
      return `You make the first move.${left}`;
    case "them":
      return `${name} makes the first move.${left}`;
    case "either":
      return "Either of you can say hi first.";
    default:
      return "Tap to open the chat.";
  }
}
