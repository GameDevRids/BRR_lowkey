import "server-only";
import { serviceClient } from "@/lib/supabase/server";

export const PHOTO_BUCKET = "photos";
export const VOICE_BUCKET = "voice";
export const SIGNED_URL_SECONDS = 120;

/**
 * Short-lived signed URLs for photos the caller has ALREADY been authorised to
 * see (their own, a match's, a deck card's). Never pass paths from the client.
 */
export async function signPhotoPaths(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (paths.length === 0) return out;
  const { data } = await serviceClient().storage.from(PHOTO_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
  for (const row of data ?? []) if (row.path && row.signedUrl) out.set(row.path, row.signedUrl);
  return out;
}

/** A 60-second link to a voice note the database has already authorised. */
export async function signVoicePath(path: string): Promise<string | null> {
  const { data } = await serviceClient().storage.from(VOICE_BUCKET).createSignedUrl(path, 60);
  return data?.signedUrl ?? null;
}

/** Removes files from Storage and clears them from the deletion queue. */
export async function removeFiles(bucket: string, paths: string[]): Promise<number> {
  if (paths.length === 0) return 0;
  const admin = serviceClient();
  const { error } = await admin.storage.from(bucket).remove(paths);
  if (error) return 0; // stays in private.media_deletions for the next sweep
  await Promise.all(paths.map((p) => admin.rpc("media_deleted", { p_bucket: bucket, p_path: p })));
  return paths.length;
}

export const removePhotoFiles = (paths: string[]) => removeFiles(PHOTO_BUCKET, paths);
