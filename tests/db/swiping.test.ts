import { beforeEach, describe, expect, it } from "vitest";
import { as, createAuthUser, errorOf, freshDb, istDateOffset, pgArray, runMigration, type Db } from "./harness";

let db: Db;

type Gender = "woman" | "man" | "nonbinary";
type Person = { id: string; email: string; gender: Gender; showMe: Gender[] };

// College comes from the email domain: northfield=1, riverside=2, hillcrest=3.
const ANANYA: Person = { id: "00000000-0000-4000-8000-0000000000a1", email: "ananya@northfield.test", gender: "woman", showMe: ["man", "nonbinary"] };
const KABIR: Person = { id: "00000000-0000-4000-8000-0000000000b2", email: "kabir@riverside.test", gender: "man", showMe: ["woman"] };
const ARJUN: Person = { id: "00000000-0000-4000-8000-0000000000c3", email: "arjun@northfield.test", gender: "man", showMe: ["woman"] };
const SAM: Person = { id: "00000000-0000-4000-8000-0000000000d4", email: "sam@hillcrest.test", gender: "nonbinary", showMe: ["woman", "nonbinary"] };
const ROHAN: Person = { id: "00000000-0000-4000-8000-0000000000e5", email: "rohan@hillcrest.test", gender: "man", showMe: ["man"] };
const ALL = [ANANYA, KABIR, ARJUN, SAM, ROHAN];

async function makeMember(p: Person, photo = true) {
  await createAuthUser(db, p.id, p.email);
  await as(db, "authenticated", p.id, async (tx) => {
    await tx.query("select public.complete_onboarding($1::date, true, true, 'v1')", [istDateOffset(20)]);
    await tx.query("select public.save_my_profile($1, '', $2::public.gender, $3::public.gender[], '{}')", [
      p.email.split("@")[0],
      p.gender,
      pgArray(p.showMe),
    ]);
  });
  if (photo) {
    await as(db, "service_role", null, (tx) =>
      tx.query("select public.register_photo($1, $2, 1080, 1350)", [p.id, `${p.id}/11111111-1111-4111-8111-111111111111.webp`]),
    );
  }
}

const deck = (viewer: Person, college: number | null = null, exclude: string[] = []) =>
  as(db, "authenticated", viewer.id, (tx) =>
    tx.query<{ user_id: string }>("select user_id from public.get_deck($1::smallint, $2::uuid[], 10)", [college, pgArray(exclude)]),
  ).then((r) => r.rows.map((x) => x.user_id).sort());

const swipe = (who: Person, target: string, like: boolean) =>
  as(db, "authenticated", who.id, (tx) =>
    tx.query<{ r: { result: string; match_id?: string } }>("select public.swipe($1, $2) as r", [target, like]),
  ).then((r) => r.rows[0].r);

const matches = (who: Person) =>
  as(db, "authenticated", who.id, (tx) =>
    tx.query<{ user_id: string; i_move: string; nickname: string }>("select user_id, i_move, nickname from public.my_matches()"),
  ).then((r) => r.rows);

beforeEach(async () => {
  db = await freshDb();
  for (const p of ALL) await makeMember(p);
});

describe("who appears in the deck", () => {
  it("shows only people whose 'show me' fits both ways", async () => {
    // Ananya (woman, wants men/nb): Kabir and Arjun want women; Sam wants women/nb; Rohan wants men.
    expect(await deck(ANANYA)).toEqual([ANANYA.id, KABIR.id, ARJUN.id, SAM.id].filter((x) => x !== ANANYA.id).sort());
    expect(await deck(KABIR)).toEqual([ANANYA.id]);
    expect(await deck(ROHAN)).toEqual([]);
    expect(await deck(SAM)).toEqual([ANANYA.id]);
  });

  it("filters by college", async () => {
    expect(await deck(ANANYA, 2)).toEqual([KABIR.id]);
    expect(await deck(ANANYA, 1)).toEqual([ARJUN.id]);
  });

  it("skips cards the client already holds", async () => {
    expect(await deck(ANANYA, null, [KABIR.id, SAM.id])).toEqual([ARJUN.id]);
  });

  it("hides the same college both ways when either person turns it on", async () => {
    await db.query("update public.profiles set hide_own_college = true where user_id = $1", [ARJUN.id]);
    expect(await deck(ANANYA)).not.toContain(ARJUN.id);
    expect(await deck(ARJUN)).toEqual([]);
    await db.query("update public.profiles set hide_own_college = false where user_id = $1", [ARJUN.id]);
    await db.query("update public.profiles set hide_own_college = true where user_id = $1", [ANANYA.id]);
    expect(await deck(ARJUN)).toEqual([]);
    expect(await deck(ANANYA)).toContain(KABIR.id); // other colleges still shown
  });

  it("hides paused profiles, and a paused person sees no one", async () => {
    await db.query("update public.profiles set paused = true where user_id = $1", [KABIR.id]);
    expect(await deck(ANANYA)).not.toContain(KABIR.id);
    expect(await deck(KABIR)).toEqual([]);
  });

  it("hides blocked people in both directions", async () => {
    await db.query("insert into public.blocks (blocker, blocked) values ($1, $2)", [KABIR.id, ANANYA.id]);
    expect(await deck(ANANYA)).not.toContain(KABIR.id);
    expect(await deck(KABIR)).toEqual([]);
  });

  it("hides people without a photo, banned or age-locked accounts", async () => {
    await db.query("delete from public.photos where user_id = $1", [SAM.id]);
    await db.query("update private.accounts set status = 'banned' where user_id = $1", [KABIR.id]);
    expect(await deck(ANANYA)).toEqual([ARJUN.id]);
  });

  it("returns only public card fields, never email, DOB or account data", async () => {
    const { fields } = await as(db, "authenticated", KABIR.id, (tx) => tx.query("select * from public.get_deck(null, '{}', 1)"));
    expect(fields.map((f) => f.name).sort()).toEqual(
      ["age", "bio", "college_id", "college_name", "interests", "nickname", "photo_paths", "user_id"].sort(),
    );
  });

  it("is rate limited, to slow scraping", async () => {
    for (let i = 0; i < 120; i++) await deck(KABIR);
    expect(await deck(KABIR)).toEqual([]);
  });
});

describe("swiping and matching", () => {
  it("a pass hides someone for 30 days, a like hides them for good", async () => {
    expect((await swipe(ANANYA, KABIR.id, false)).result).toBe("passed");
    expect((await swipe(ANANYA, ARJUN.id, true)).result).toBe("liked");
    expect(await deck(ANANYA)).toEqual([SAM.id]);
    await db.query("update public.swipes set created_at = now() - interval '31 days'");
    expect(await deck(ANANYA)).toEqual([KABIR.id, SAM.id].sort());
  });

  it("a mutual like makes a match either person can start, with no deadline", async () => {
    expect((await swipe(KABIR, ANANYA.id, true)).result).toBe("liked");
    const r = await swipe(ANANYA, KABIR.id, true);
    expect(r).toMatchObject({ result: "match", i_move: "either" });
    const { rows } = await db.query("select first_mover::text, opener_deadline from public.matches");
    expect(rows).toEqual([{ first_mover: "either", opener_deadline: null }]);
    expect(await matches(ANANYA)).toEqual([{ user_id: KABIR.id, i_move: "either", nickname: "kabir" }]);
    expect(await matches(KABIR)).toEqual([{ user_id: ANANYA.id, i_move: "either", nickname: "ananya" }]);
    expect(await deck(ANANYA)).not.toContain(KABIR.id);
  });

  it("a quiet match never expires for lack of a first message", async () => {
    await swipe(KABIR, ANANYA.id, true);
    await swipe(ANANYA, KABIR.id, true);
    await db.query("update public.matches set created_at = now() - interval '30 days'");
    const swept = await as(db, "service_role", null, (tx) => tx.query<{ n: number }>("select public.expire_overdue_matches() as n"));
    expect(swept.rows[0].n).toBe(0);
    expect(await matches(KABIR)).toHaveLength(1);
    expect(
      await errorOf(as(db, "authenticated", ANANYA.id, (tx) => tx.query("select public.expire_overdue_matches()"))),
    ).toMatch(/permission denied/);
  });

  it("refuses swipes on people you can't see, without saying why", async () => {
    expect((await swipe(KABIR, ARJUN.id, true)).result).toBe("not_visible"); // men who want women
    expect((await swipe(KABIR, KABIR.id, true)).result).toBe("not_visible");
    expect((await swipe(KABIR, "00000000-0000-4000-8000-000000000999", true)).result).toBe("not_visible");
  });

  it("a like is final and can't be repeated or undone", async () => {
    await swipe(ANANYA, KABIR.id, true);
    expect((await swipe(ANANYA, KABIR.id, true)).result).toBe("already");
    expect((await swipe(ANANYA, KABIR.id, false)).result).toBe("already");
  });

  it("limits likes per day", async () => {
    await db.query("insert into private.rate_limits (key, window_start, hits) select 'u:' || $1 || ':like', to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), 150", [ANANYA.id]);
    expect((await swipe(ANANYA, KABIR.id, true)).result).toBe("rate_limited");
    expect((await swipe(ANANYA, KABIR.id, false)).result).toBe("passed");
  });
});

describe("privacy of swipes and matches", () => {
  beforeEach(async () => {
    await swipe(KABIR, ANANYA.id, true);
    await swipe(ANANYA, KABIR.id, true);
    await swipe(ARJUN, ANANYA.id, true);
  });

  it("nobody can read the swipes table, so 'who liked me' never leaks", async () => {
    for (const who of [ANANYA, KABIR]) {
      expect(await errorOf(as(db, "authenticated", who.id, (tx) => tx.query("select * from public.swipes")))).toMatch(/permission denied/);
    }
  });

  it("people outside a match can't see it", async () => {
    const rows = await as(db, "authenticated", ARJUN.id, (tx) => tx.query("select * from public.matches"));
    expect(rows.rows).toEqual([]);
    expect(await matches(ARJUN)).toEqual([]);
    const mine = await as(db, "authenticated", ANANYA.id, (tx) => tx.query("select * from public.matches"));
    expect(mine.rows).toHaveLength(1);
  });

  it("nobody can write swipes, matches or blocks directly", async () => {
    for (const sql of [
      `insert into public.swipes (swiper, target, liked) values ('${ARJUN.id}', '${SAM.id}', true)`,
      `insert into public.matches (user_a, user_b, first_mover) values ('${ANANYA.id}', '${ARJUN.id}', 'either')`,
      `update public.matches set opener_deadline = now() + interval '1 year'`,
      `update public.matches set status = 'active'`,
      `delete from public.matches`,
      `insert into public.blocks (blocker, blocked) values ('${ARJUN.id}', '${SAM.id}')`,
      `select * from public.blocks`,
    ]) {
      expect(await errorOf(as(db, "authenticated", ARJUN.id, (tx) => tx.query(sql))), sql).toMatch(/permission denied/);
    }
  });

  it("anon can't call any of it", async () => {
    for (const sql of ["select * from public.get_deck()", `select public.swipe('${ANANYA.id}', true)`, "select * from public.my_matches()"]) {
      expect(await errorOf(as(db, "anon", null, (tx) => tx.query(sql)))).toMatch(/permission denied/);
    }
  });

  it("blocking hides an existing match from both people", async () => {
    await db.query("insert into public.blocks (blocker, blocked) values ($1, $2)", [ANANYA.id, KABIR.id]);
    expect(await matches(ANANYA)).toEqual([]);
    expect(await matches(KABIR)).toEqual([]);
  });
});

describe("0010: either person can message first", () => {
  it("opens up woman-first matches that existed before it ran", async () => {
    db = await freshDb("0010");
    for (const p of [ANANYA, KABIR]) await makeMember(p);
    await swipe(KABIR, ANANYA.id, true);
    const m = (await swipe(ANANYA, KABIR.id, true)) as { match_id: string; i_move?: string };
    expect(m.i_move).toBe("me"); // the old rule, before 0010
    const kabirSends = () =>
      as(db, "authenticated", KABIR.id, (tx) => tx.query<{ r: { result: string } }>("select public.send_message($1, 'hi', '24h') as r", [m.match_id])).then((r) => r.rows[0].r.result);
    expect(await kabirSends()).toBe("not_your_move");

    await runMigration(db, "0010_open_messaging.sql");
    const { rows } = await db.query("select first_mover::text, opener_deadline from public.matches");
    expect(rows).toEqual([{ first_mover: "either", opener_deadline: null }]);
    expect(await kabirSends()).toBe("ok");
  });
});
