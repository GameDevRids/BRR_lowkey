"use client";
/* eslint-disable @next/next/no-img-element -- photos use short-lived signed URLs;
   next/image would fetch and cache them on our server, which we don't want. */

import Link from "next/link";
import { useActionState, useRef, useState, useTransition } from "react";
import { ErrorText } from "@/components/ui";
import { deletePhoto, reorderPhotos, saveProfile, uploadPhoto, type ActionState } from "./actions";

type Gender = "woman" | "man" | "nonbinary";
type Profile = { nickname: string; bio: string; gender: Gender; show_me: Gender[]; interests: string[] };
type Photo = { id: string; url: string };

const I_AM: [Gender, string][] = [
  ["woman", "Woman"],
  ["man", "Man"],
  ["nonbinary", "Non-binary"],
];
const SHOW_ME: [Gender, string][] = [
  ["woman", "Women"],
  ["man", "Men"],
  ["nonbinary", "Non-binary people"],
];
const SUGGESTED = ["music", "chai", "cricket", "coding", "design", "poetry", "treks", "film", "gym", "fests", "art", "cats"];

const chip =
  "cursor-pointer rounded-full border border-line bg-glass px-[15px] py-2 text-[13px] font-semibold has-[:checked]:border-text has-[:checked]:bg-text has-[:checked]:text-plum has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-cyan";

export function ProfileEditor({ profile, photos, setup }: { profile: Profile | null; photos: Photo[]; setup: boolean }) {
  const [saveState, saveAction, saving] = useActionState<ActionState, FormData>(saveProfile, {});
  const [upState, upAction, uploading] = useActionState<ActionState, FormData>(uploadPhoto, {});
  const [photoError, setPhotoError] = useState("");
  const [busy, startBusy] = useTransition();
  const [interests, setInterests] = useState<string[]>(profile?.interests ?? []);
  const [bio, setBio] = useState(profile?.bio ?? "");
  const uploadForm = useRef<HTMLFormElement>(null);

  const addInterest = (raw: string) => {
    const t = raw.trim().toLowerCase().slice(0, 24);
    if (t && !interests.includes(t) && interests.length < 8) setInterests([...interests, t]);
  };

  const remove = (id: string) =>
    startBusy(async () => {
      const r = await deletePhoto(id);
      setPhotoError(r.error ?? "");
    });
  const makeMain = (id: string) =>
    startBusy(async () => {
      const r = await reorderPhotos([id, ...photos.map((p) => p.id).filter((x) => x !== id)]);
      setPhotoError(r.error ?? "");
    });

  const saved = Boolean(saveState.ok) || Boolean(profile);
  const ready = saved && photos.length > 0;

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-3" aria-labelledby="photos-h">
        <h3 id="photos-h" className="text-lg">
          Photos <span className="text-[13px] font-normal text-mute">({photos.length}/6, first is your main photo)</span>
        </h3>
        <div className="grid grid-cols-3 gap-2">
          {photos.map((p, i) => (
            <div key={p.id} className="relative aspect-[4/5] overflow-hidden rounded-[18px] bg-card">
              <img src={p.url} alt={`Your photo ${i + 1}`} className="size-full object-cover" />
              {i === 0 ? (
                <span className="chip absolute top-1.5 left-1.5 bg-[rgb(20_11_36/0.7)]">Main</span>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => makeMain(p.id)}
                  className="chip absolute top-1.5 left-1.5 bg-[rgb(20_11_36/0.7)]"
                >
                  Make main
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => remove(p.id)}
                aria-label={`Remove photo ${i + 1}`}
                className="absolute top-1.5 right-1.5 grid size-7 place-items-center rounded-full bg-[rgb(20_11_36/0.7)] text-sm"
              >
                ✕
              </button>
            </div>
          ))}
          {photos.length < 6 && (
            <form ref={uploadForm} action={upAction} className="contents">
              <label
                className={`surface grid aspect-[4/5] cursor-pointer place-items-center rounded-[18px] text-center text-[13px] text-mute ${
                  uploading ? "opacity-50" : ""
                }`}
              >
                {uploading ? "Uploading…" : "+ Add photo"}
                <input
                  type="file"
                  name="photo"
                  accept="image/jpeg,image/png,image/webp,image/avif,image/heic"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && f.size > 8 * 1024 * 1024) {
                      setPhotoError("Photos must be under 8 MB.");
                      e.target.value = "";
                      return;
                    }
                    setPhotoError("");
                    uploadForm.current?.requestSubmit();
                  }}
                />
              </label>
            </form>
          )}
        </div>
        <p className="text-[13px] text-mute">
          We remove location and camera details from every photo before saving it. Only verified students can see them.
        </p>
        <ErrorText>{photoError || upState.error}</ErrorText>
      </section>

      <form action={saveAction} className="flex flex-col gap-4">
        <label className="field">
          Nickname
          <input className="input" name="nickname" maxLength={20} required defaultValue={profile?.nickname} placeholder="What people see" />
        </label>

        <fieldset className="field">
          <legend className="mb-2">I am</legend>
          <div className="flex flex-wrap gap-2">
            {I_AM.map(([v, l]) => (
              <label key={v} className={chip}>
                <input className="sr-only" type="radio" name="gender" value={v} defaultChecked={profile?.gender === v} required />
                {l}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="field">
          <legend className="mb-2">Show me</legend>
          <div className="flex flex-wrap gap-2">
            {SHOW_ME.map(([v, l]) => (
              <label key={v} className={chip}>
                <input className="sr-only" type="checkbox" name="show_me" value={v} defaultChecked={profile?.show_me.includes(v)} />
                {l}
              </label>
            ))}
          </div>
          <span className="text-[13px] font-normal text-mute">Pick all that apply.</span>
        </fieldset>

        <label className="field">
          <span className="flex justify-between">
            Bio <span className="font-normal text-mute">{bio.length}/300</span>
          </span>
          <textarea
            className="input min-h-24 resize-none"
            name="bio"
            maxLength={300}
            rows={3}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Library by day, open mic by night."
          />
        </label>

        <div className="field">
          <span>
            Interests <span className="font-normal text-mute">({interests.length}/8)</span>
          </span>
          <input type="hidden" name="interests" value={interests.join(",")} />
          {interests.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {interests.map((t) => (
                <button key={t} type="button" className="chip font-normal" onClick={() => setInterests(interests.filter((x) => x !== t))}>
                  {t} ✕
                </button>
              ))}
            </div>
          )}
          <input
            className="input"
            maxLength={24}
            placeholder="Type one and press Enter"
            enterKeyHint="done"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                addInterest(e.currentTarget.value);
                e.currentTarget.value = "";
              }
            }}
          />
          <div className="flex flex-wrap gap-2">
            {SUGGESTED.filter((s) => !interests.includes(s)).map((s) => (
              <button key={s} type="button" className="chip font-normal text-mute" onClick={() => addInterest(s)}>
                + {s}
              </button>
            ))}
          </div>
        </div>

        <ErrorText>{saveState.error}</ErrorText>
        {saveState.ok && !setup ? <p className="font-semibold text-cyan">Saved.</p> : null}
        <button className="btn-main" disabled={saving} aria-busy={saving} data-state={saveState.ok && !setup ? "done" : undefined}>
          {saving ? "Saving…" : "Save profile"}
        </button>
      </form>

      {setup && (
        <div className="box">
          <p>{ready ? "You're all set." : "Save your profile and add at least one photo to start swiping."}</p>
          {ready ? (
            <Link className="btn-alt" href="/home">
              Start swiping
            </Link>
          ) : null}
        </div>
      )}
    </div>
  );
}
