import { beforeEach, describe, expect, it } from "vitest";
import { as, createAuthUser, errorOf, freshDb, istDateOffset, pgArray, type Db } from "./harness";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const P = "00000000-0000-4000-8000-00000000000c"; // signed up, not onboarded

let db: Db;

async function member(uid: string, email: string) {
  await createAuthUser(db, uid, email);
  await as(db, "authenticated", uid, (tx) =>
    tx.query("select public.complete_onboarding($1::date, true, true, 'v1')", [istDateOffset(20)]),
  );
}

type ProfileInput = { nickname?: string; bio?: string; gender?: string; showMe?: string[]; interests?: string[] };
const save = (uid: string, p: ProfileInput = {}) =>
  as(db, "authenticated", uid, (tx) =>
    tx.query<{ r: string }>(
      "select public.save_my_profile($1, $2, $3::public.gender, $4::public.gender[], $5::text[]) as r",
      [p.nickname ?? "Ananya", p.bio ?? "Will judge your playlist.", p.gender ?? "woman", pgArray(p.showMe ?? ["man"]), pgArray(p.interests ?? ["music"])],
    ),
  ).then((r) => r.rows[0].r);

const photoPath = (uid: string, n: number) => `${uid}/00000000-0000-4000-8000-${String(n).padStart(12, "0")}.webp`;
const register = (uid: string, path: string) =>
  as(db, "service_role", null, (tx) =>
    tx.query<{ r: string }>("select public.register_photo($1, $2, 1080, 1350) as r", [uid, path]),
  ).then((r) => r.rows[0].r);

const myPhotos = (uid: string) =>
  as(db, "authenticated", uid, (tx) =>
    tx.query<{ id: string; path: string; position: number }>("select id, path, position from public.photos order by position"),
  ).then((r) => r.rows);

beforeEach(async () => {
  db = await freshDb();
  await member(A, "ananya@northfield.test");
  await member(B, "kabir@riverside.test");
  await createAuthUser(db, P, "pending@hillcrest.test");
});

describe("saving a profile", () => {
  it("creates and then updates my profile, cleaning the input", async () => {
    expect(
      await save(A, {
        nickname: "  Ananya \t K ",
        bio: "line one\r\n\n\n\nline two\u0007",
        showMe: ["man", "woman", "man"],
        interests: [" Indie Music ", "momos", "indie music", ""],
      }),
    ).toBe("ok");
    const { rows } = await as(db, "authenticated", A, (tx) =>
      tx.query("select nickname, bio, show_me::text[] as show_me, interests, college_id from public.profiles"),
    );
    expect(rows).toEqual([
      { nickname: "Ananya K", bio: "line one\n\nline two", show_me: ["woman", "man"], interests: ["indie music", "momos"], college_id: 1 },
    ]);
    expect(await save(A, { nickname: "Anu" })).toBe("ok");
  });

  it("rejects bad input with a code, not an error", async () => {
    expect(await save(A, { nickname: "   " })).toBe("bad_nickname");
    expect(await save(A, { nickname: "x".repeat(21) })).toBe("bad_nickname");
    expect(await save(A, { bio: "x".repeat(301) })).toBe("bad_bio");
    expect(await save(A, { showMe: [] })).toBe("bad_show_me");
    expect(await save(A, { interests: Array.from({ length: 9 }, (_, i) => `i${i}`) })).toBe("bad_interests");
    expect(await save(A, { interests: ["x".repeat(25)] })).toBe("bad_interests");
  });

  it("only onboarded members can have a profile", async () => {
    expect(await save(P)).toBe("not_member");
    expect(await errorOf(as(db, "anon", null, (tx) => tx.query("select public.save_my_profile('a','',null,null,null)")))).toMatch(
      /permission denied/,
    );
  });

  it("lets gender change at most once in 30 days", async () => {
    expect(await save(A, { gender: "woman" })).toBe("ok");
    expect(await save(A, { gender: "nonbinary" })).toBe("ok");
    expect(await save(A, { gender: "woman" })).toBe("gender_locked");
    await db.query("update public.profiles set gender_changed_at = now() - interval '31 days' where user_id = $1", [A]);
    expect(await save(A, { gender: "woman" })).toBe("ok");
  });
});

describe("profile privacy", () => {
  beforeEach(async () => {
    await save(A);
    await save(B, { nickname: "Kabir", gender: "man", showMe: ["woman"] });
    await register(B, photoPath(B, 1));
  });

  it("I can read only my own profile and photos", async () => {
    const profiles = await as(db, "authenticated", A, (tx) => tx.query<{ user_id: string }>("select user_id from public.profiles"));
    expect(profiles.rows).toEqual([{ user_id: A }]);
    expect(await myPhotos(A)).toEqual([]);
  });

  it("anon can read nothing", async () => {
    for (const sql of ["select * from public.profiles", "select * from public.photos"]) {
      expect(await errorOf(as(db, "anon", null, (tx) => tx.query(sql)))).toMatch(/permission denied/);
    }
  });

  it("users cannot write profiles or photos directly, even their own", async () => {
    for (const sql of [
      `update public.profiles set nickname = 'x' where user_id = '${A}'`,
      `update public.profiles set college_id = 2`,
      `insert into public.profiles (user_id, college_id, nickname, gender, show_me) values ('${A}', 2, 'x', 'man', '{woman}')`,
      `delete from public.profiles`,
      `insert into public.photos (user_id, path, position, width, height) values ('${A}', '${photoPath(A, 9)}', 0, 1, 1)`,
      `update public.photos set user_id = '${A}'`,
      `delete from public.photos`,
    ]) {
      expect(await errorOf(as(db, "authenticated", A, (tx) => tx.query(sql))), sql).toMatch(/permission denied/);
    }
  });

  it("users cannot register photos, delete or reorder someone else's", async () => {
    expect(
      await errorOf(as(db, "authenticated", A, (tx) => tx.query(`select public.register_photo('${A}', '${photoPath(A, 2)}', 1, 1)`))),
    ).toMatch(/permission denied/);
    const [bPhoto] = await myPhotos(B);
    const del = await as(db, "authenticated", A, (tx) => tx.query<{ r: string | null }>("select public.delete_my_photo($1) as r", [bPhoto.id]));
    expect(del.rows[0].r).toBeNull();
    const re = await as(db, "authenticated", A, (tx) =>
      tx.query<{ r: boolean }>("select public.reorder_my_photos($1::uuid[]) as r", [pgArray([bPhoto.id])]),
    );
    expect(re.rows[0].r).toBe(false);
    expect(await myPhotos(B)).toHaveLength(1);
  });

  it("the photos bucket is private", async () => {
    const { rows } = await db.query("select public, allowed_mime_types from storage.buckets where id = 'photos'");
    expect(rows).toEqual([{ public: false, allowed_mime_types: ["image/webp"] }]);
  });
});

describe("photo slots", () => {
  it("holds at most six, keeps positions tidy on delete and reorders", async () => {
    for (let i = 1; i <= 6; i++) expect(await register(A, photoPath(A, i))).toBe("ok");
    expect(await register(A, photoPath(A, 7))).toBe("too_many");

    let photos = await myPhotos(A);
    expect(photos.map((p) => p.position)).toEqual([0, 1, 2, 3, 4, 5]);

    const del = await as(db, "authenticated", A, (tx) => tx.query<{ r: string }>("select public.delete_my_photo($1) as r", [photos[1].id]));
    expect(del.rows[0].r).toBe(photoPath(A, 2));
    const queued = await db.query("select bucket, path from private.media_deletions");
    expect(queued.rows).toEqual([{ bucket: "photos", path: photoPath(A, 2) }]);

    photos = await myPhotos(A);
    expect(photos.map((p) => p.position)).toEqual([0, 1, 2, 3, 4]);

    const reversed = photos.map((p) => p.id).reverse();
    const ok = await as(db, "authenticated", A, (tx) => tx.query<{ r: boolean }>("select public.reorder_my_photos($1::uuid[]) as r", [pgArray(reversed)]));
    expect(ok.rows[0].r).toBe(true);
    expect((await myPhotos(A)).map((p) => p.id)).toEqual(reversed);

    const partial = await as(db, "authenticated", A, (tx) =>
      tx.query<{ r: boolean }>("select public.reorder_my_photos($1::uuid[]) as r", [pgArray(reversed.slice(1))]),
    );
    expect(partial.rows[0].r).toBe(false);
  });

  it("refuses paths outside the owner's folder and non-members", async () => {
    expect(await errorOf(register(A, photoPath(B, 1)))).toMatch(/check constraint/);
    expect(await errorOf(register(A, `${A}/../../x.webp`))).toMatch(/check constraint/);
    expect(await register(P, photoPath(P, 1))).toBe("not_member");
  });

  it("my_account reports the profile complete only with a profile and a photo", async () => {
    const complete = () =>
      as(db, "authenticated", A, (tx) => tx.query<{ profile_complete: boolean }>("select profile_complete from public.my_account()")).then(
        (r) => r.rows[0].profile_complete,
      );
    expect(await complete()).toBe(false);
    await save(A);
    expect(await complete()).toBe(false);
    await register(A, photoPath(A, 1));
    expect(await complete()).toBe(true);
  });

  it("media_deleted is server-only", async () => {
    expect(await errorOf(as(db, "authenticated", A, (tx) => tx.query("select public.media_deleted('photos', 'x')")))).toMatch(
      /permission denied/,
    );
  });
});
