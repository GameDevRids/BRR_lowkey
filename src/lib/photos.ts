import "server-only";
import { serviceClient } from "@/lib/supabase/server";

export const PHOTO_BUCKET = "photos";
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

/** Removes files from Storage and clears them from the deletion queue. */
export async function removePhotoFiles(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const admin = serviceClient();
  const { error } = await admin.storage.from(PHOTO_BUCKET).remove(paths);
  if (error) return; // left in private.media_deletions for the scheduled sweep
  await Promise.all(paths.map((p) => admin.rpc("media_deleted", { p_bucket: PHOTO_BUCKET, p_path: p })));
}
