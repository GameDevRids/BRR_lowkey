import { timingSafeEqual } from "node:crypto";
import { removeFiles } from "@/lib/photos";
import { serviceClient } from "@/lib/supabase/server";

/**
 * Deletes expired messages and their files. Call every 5 minutes from a
 * scheduler (Vercel Cron, pg_cron + pg_net, GitHub Actions) with
 * `Authorization: Bearer $CRON_SECRET`. pg_cron also deletes the rows on its
 * own; this route is what removes the files from Storage.
 */
export async function GET(request: Request) {
  const secret = Buffer.from(process.env.CRON_SECRET ?? "");
  const given = Buffer.from(request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "");
  // Compare byte lengths: timingSafeEqual throws (a 500) on a non-ASCII header of the same character length.
  const ok = secret.length >= 32 && given.length === secret.length && timingSafeEqual(given, secret);
  if (!ok) return new Response("Not found", { status: 404 });

  const { data, error } = await serviceClient().rpc("sweep_expired");
  if (error) return Response.json({ ok: false }, { status: 500 });

  const byBucket = new Map<string, string[]>();
  for (const row of (data ?? []) as { bucket: string; path: string }[]) {
    byBucket.set(row.bucket, [...(byBucket.get(row.bucket) ?? []), row.path]);
  }
  let removed = 0;
  for (const [bucket, paths] of byBucket) {
    for (let i = 0; i < paths.length; i += 100) removed += await removeFiles(bucket, paths.slice(i, i + 100));
  }
  // Counts only: never paths, ids or anything personal in responses or logs.
  return Response.json({ ok: true, queued: (data ?? []).length, removed });
}
