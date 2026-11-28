"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { MAX_UPLOAD_BYTES, PhotoError, processPhoto } from "@/lib/images";
import { PHOTO_BUCKET, removePhotoFiles } from "@/lib/photos";
import { hit, limitKey } from "@/lib/rate-limit";
import { serviceClient, userClient } from "@/lib/supabase/server";

export type ActionState = { error?: string; ok?: boolean };

const GENDERS = ["woman", "man", "nonbinary"] as const;

const profileSchema = z.object({
  nickname: z.string().trim().min(1, "Add a nickname.").max(20, "Keep your nickname to 20 characters."),
  bio: z.string().max(300, "Keep your bio to 300 characters."),
  gender: z.enum(GENDERS, { error: "Choose how you identify." }),
  show_me: z.array(z.enum(GENDERS)).min(1, "Choose who you want to see."),
  interests: z.array(z.string().trim().min(1).max(24, "Keep each interest to 24 characters.")).max(8, "Up to 8 interests."),
});

const SAVE_ERRORS: Record<string, string> = {
  rate_limited: "Too many saves. Wait a little and try again.",
  not_member: "Finish joining first.",
  bad_nickname: "Add a nickname of up to 20 characters.",
  bad_bio: "Keep your bio to 300 characters.",
  bad_gender: "Choose how you identify.",
  bad_show_me: "Choose who you want to see.",
  bad_interests: "Up to 8 interests, 24 characters each.",
  gender_locked: "You changed this in the last 30 days, so it can't change again yet.",
};

/** Signed-in user's id, or a redirect to sign in. Every action checks this itself. */
async function requireUserId(): Promise<string> {
  const supabase = await userClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (!sub) redirect("/join");
  return sub;
}

export async function saveProfile(_: ActionState, form: FormData): Promise<ActionState> {
  await requireUserId();
  const parsed = profileSchema.safeParse({
    nickname: form.get("nickname") ?? "",
    bio: form.get("bio") ?? "",
    gender: form.get("gender"),
    show_me: form.getAll("show_me"),
    interests: String(form.get("interests") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await userClient();
  const { data, error } = await supabase.rpc("save_my_profile", {
    p_nickname: parsed.data.nickname,
    p_bio: parsed.data.bio,
    p_gender: parsed.data.gender,
    p_show_me: parsed.data.show_me,
    p_interests: parsed.data.interests,
  });
  if (error) return { error: "Something went wrong. Try again." };
  if (data !== "ok") return { error: SAVE_ERRORS[data as string] ?? "Something went wrong. Try again." };
  revalidatePath("/profile", "layout");
  return { ok: true };
}

const PHOTO_ERRORS: Record<string, string> = {
  too_big: "Photos must be under 8 MB.",
  not_image: "That file isn't a photo we can use. Try a JPEG, PNG or WebP.",
  too_small: "That photo is too small. Use one at least 320 pixels on each side.",
};

export async function uploadPhoto(_: ActionState, form: FormData): Promise<ActionState> {
  const uid = await requireUserId();
  const file = form.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo first." };
  if (file.size > MAX_UPLOAD_BYTES) return { error: PHOTO_ERRORS.too_big };

  if (!(await hit(limitKey("photo-upload", uid), 20, 3600))) {
    return { error: "Too many uploads. Wait a little and try again." };
  }
  const supabase = await userClient();
  const { data: count } = await supabase.rpc("my_photo_count");
  if (typeof count !== "number" || count >= 6) return { error: "You can have up to 6 photos. Remove one first." };

  let processed;
  try {
    processed = await processPhoto(Buffer.from(await file.arrayBuffer()));
  } catch (e) {
    return { error: e instanceof PhotoError ? PHOTO_ERRORS[e.code] : PHOTO_ERRORS.not_image };
  }

  // Only the re-encoded, metadata-free WebP ever reaches Storage.
  const path = `${uid}/${randomUUID()}.webp`;
  const admin = serviceClient();
  const { error: upErr } = await admin.storage
    .from(PHOTO_BUCKET)
    .upload(path, processed.data, { contentType: "image/webp", upsert: false, cacheControl: "no-store" });
  if (upErr) return { error: "Upload failed. Try again." };

  const { data: reg, error: regErr } = await admin.rpc("register_photo", {
    p_user: uid,
    p_path: path,
    p_width: processed.width,
    p_height: processed.height,
  });
  if (regErr || reg !== "ok") {
    await admin.storage.from(PHOTO_BUCKET).remove([path]);
    return { error: reg === "too_many" ? "You can have up to 6 photos. Remove one first." : "Upload failed. Try again." };
  }
  revalidatePath("/profile", "layout");
  return { ok: true };
}

const idSchema = z.uuid();

export async function deletePhoto(photoId: string): Promise<ActionState> {
  await requireUserId();
  const id = idSchema.safeParse(photoId);
  if (!id.success) return { error: "Unknown photo." };
  const supabase = await userClient();
  const { data: path, error } = await supabase.rpc("delete_my_photo", { p_photo: id.data });
  if (error || typeof path !== "string") return { error: "Couldn't remove that photo." };
  await removePhotoFiles([path]);
  revalidatePath("/profile", "layout");
  return { ok: true };
}

export async function reorderPhotos(ids: string[]): Promise<ActionState> {
  await requireUserId();
  const parsed = z.array(idSchema).max(6).safeParse(ids);
  if (!parsed.success) return { error: "Couldn't reorder your photos." };
  const supabase = await userClient();
  const { data, error } = await supabase.rpc("reorder_my_photos", { p_ids: parsed.data });
  if (error || data !== true) return { error: "Couldn't reorder your photos." };
  revalidatePath("/profile", "layout");
  return { ok: true };
}
