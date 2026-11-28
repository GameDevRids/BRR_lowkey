import "server-only";
import { signPhotoPaths } from "@/lib/photos";
import { userClient } from "@/lib/supabase/server";

export type Gender = "woman" | "man" | "nonbinary";

export type MyProfile = {
  nickname: string;
  bio: string;
  gender: Gender;
  show_me: Gender[];
  interests: string[];
};

export type MyPhoto = { id: string; url: string; width: number; height: number };

/** My own profile and photos (RLS limits both queries to my rows). */
export async function getMyProfile(): Promise<{ profile: MyProfile | null; photos: MyPhoto[] }> {
  const supabase = await userClient();
  const [{ data: profile }, { data: photos }] = await Promise.all([
    supabase.from("profiles").select("nickname, bio, gender, show_me, interests").maybeSingle<MyProfile>(),
    supabase.from("photos").select("id, path, width, height").order("position"),
  ]);
  const rows = (photos ?? []) as { id: string; path: string; width: number; height: number }[];
  const urls = await signPhotoPaths(rows.map((p) => p.path));
  return {
    profile: profile ?? null,
    photos: rows.flatMap((p) => (urls.has(p.path) ? [{ id: p.id, url: urls.get(p.path)!, width: p.width, height: p.height }] : [])),
  };
}
