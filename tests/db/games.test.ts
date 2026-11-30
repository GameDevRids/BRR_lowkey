import { beforeEach, describe, expect, it } from "vitest";
import { as, createAuthUser, errorOf, freshDb, istDateOffset, pgArray, type Db } from "./harness";

let db: Db;

type Gender = "woman" | "man" | "nonbinary";
type P = { id: string; email: string; gender: Gender; showMe: Gender[] };
const W: P = { id: "00000000-0000-4000-8000-0000000000a1", email: "ananya@northfield.test", gender: "woman", showMe: ["man"] };
const M: P = { id: "00000000-0000-4000-8000-0000000000b2", email: "kabir@riverside.test", gender: "man", showMe: ["woman"] };
const X: P = { id: "00000000-0000-4000-8000-0000000000c3", email: "arjun@northfield.test", gender: "man", showMe: ["woman"] };

async function makeMember(p: P) {
  await createAuthUser(db, p.id, p.email);
  await as(db, "authenticated", p.id, async (tx) => {
    await tx.query("select public.complete_onboarding($1::date, true, true, 'v1')", [istDateOffset(20)]);
    await tx.query("select public.save_my_profile($1, '', $2::public.gender, $3::public.gender[], '{}')", [p.email.split("@")[0], p.gender, pgArray(p.showMe)]);
  });
  await as(db, "service_role", null, (tx) =>
    tx.query("select public.register_photo($1, $2, 1080, 1350)", [p.id, `${p.id}/11111111-1111-4111-8111-111111111111.webp`]),
  );
}

const rpc = <T,>(who: P, sql: string, args: unknown[] = []) =>
  as(db, "authenticated", who.id, (tx) => tx.query<{ r: T }>(`select ${sql} as r`, args)).then((r) => r.rows[0].r);
type State = {
  kind: string;
  prompts: string[][];
  mine: { answers: number[] | null; statements: string[] | null; lie: number | null; guess: number | null };
  theirs: { done?: boolean; answers?: number[] | null; wrote?: boolean; statements?: string[] | null; lie?: number | null; guess?: number | null };
} | null;
const start = (who: P, kind: string) => rpc<{ result: string; game_id?: string }>(who, "public.start_game($1, $2)", [match, kind]);
const state = (who: P, game: string) => rpc<State>(who, "public.game_state($1)", [game]);
const sweep = () => as(db, "service_role", null, (tx) => tx.query("select * from public.sweep_expired()"));

let match: string;
beforeEach(async () => {
  db = await freshDb();
  for (const p of [W, M, X]) await makeMember(p);
  await rpc(M, "public.swipe($1, true)", [W.id]);
  match = (await rpc<{ match_id: string }>(W, "public.swipe($1, true)", [M.id])).match_id;
});

describe("starting a game", () => {
  it("only the two people in the match can start or see it", async () => {
    const g = await start(W, "this_or_that");
    expect(g.result).toBe("ok");
    expect(await start(M, "this_or_that")).toEqual(g); // the same running game
    expect((await start(X, "this_or_that")).result).toBe("no_match");
    expect((await start(W, "poker")).result).toBe("bad_kind");
    expect(await state(X, g.game_id!)).toBeNull();
    const seen = await as(db, "authenticated", X.id, (tx) => tx.query("select id from public.games"));
    expect(seen.rows).toEqual([]);
    const own = await as(db, "authenticated", M.id, (tx) => tx.query<{ id: string }>("select id from public.games"));
    expect(own.rows).toEqual([{ id: g.game_id }]);
  });

  it("nobody can write games or read moves directly", async () => {
    const g = (await start(W, "two_truths")).game_id!;
    for (const sql of [
      `insert into public.games (match_id, kind, created_by) values ('${match}', 'two_truths', '${W.id}')`,
      `update public.games set expires_at = now() + interval '1 year'`,
      `delete from public.games`,
      `select * from private.game_moves`,
      `insert into private.game_moves (game_id, player, lie) values ('${g}', '${W.id}', 0)`,
    ]) {
      expect(await errorOf(as(db, "authenticated", W.id, (tx) => tx.query(sql))), sql).toMatch(/permission denied/);
    }
  });
});

describe("This or That", () => {
  it("keeps each person's picks private until both have answered", async () => {
    const g = (await start(W, "this_or_that")).game_id!;
    const s = await state(W, g);
    expect(s!.prompts).toHaveLength(5);
    const picks = (who: P, a: number[]) => rpc<string>(who, "public.play_this_or_that($1, $2::smallint[])", [g, `{${a.join(",")}}`]);

    expect(await picks(W, [0, 1, 1])).toBe("bad_input");
    expect(await picks(W, [0, 1, 1, 0, 2])).toBe("bad_input");
    expect(await picks(W, [0, 1, 1, 0, 1])).toBe("ok");
    expect(await picks(W, [1, 1, 1, 1, 1])).toBe("already");
    expect((await state(M, g))!.theirs).toEqual({ done: true, answers: null }); // he can't peek
    expect(await picks(M, [0, 0, 1, 0, 1])).toBe("ok");
    expect((await state(M, g))!.theirs.answers).toEqual([0, 1, 1, 0, 1]);
    expect((await state(W, g))!.theirs.answers).toEqual([0, 0, 1, 0, 1]);
  });
});

describe("Two Truths and a Lie", () => {
  it("reveals the other's statements once both wrote, and the lie only after a guess", async () => {
    const g = (await start(M, "two_truths")).game_id!;
    const write = (who: P, s: string[], lie: number) => rpc<string>(who, "public.play_two_truths($1, $2::text[], $3)", [g, pgArray(s), lie]);
    const guess = (who: P, n: number) => rpc<string>(who, "public.guess_lie($1, $2)", [g, n]);

    expect(await write(W, ["a", "b"], 0)).toBe("bad_input");
    expect(await write(W, ["a", "b", "x".repeat(121)], 0)).toBe("bad_input");
    expect(await write(W, ["I topped maths", "I have a cat", "I've been to Ladakh"], 2)).toBe("ok");
    expect(await guess(M, 2)).toBe("not_ready"); // he hasn't written his yet
    expect((await state(M, g))!.theirs).toMatchObject({ wrote: true, statements: null, lie: null });

    expect(await write(M, ["I play guitar", "I can't swim", "I was born in Pune"], 1)).toBe("ok");
    expect((await state(M, g))!.theirs).toMatchObject({ statements: ["I topped maths", "I have a cat", "I've been to Ladakh"], lie: null });
    expect(await guess(M, 0)).toBe("ok");
    expect(await guess(M, 2)).toBe("already");
    expect((await state(M, g))!.theirs.lie).toBe(2); // revealed to him after his guess
    expect((await state(W, g))!.theirs).toMatchObject({ lie: null, guess: 0 }); // she sees his guess, not his lie yet
  });
});

describe("ending", () => {
  it("block or unmatch ends the game at once, and the sweep deletes it", async () => {
    const g = (await start(W, "this_or_that")).game_id!;
    await rpc(M, "public.play_this_or_that($1, '{0,0,0,0,0}'::smallint[])", [g]);
    await rpc(W, "public.unmatch($1)", [match]);
    expect(await state(W, g)).toBeNull();
    expect(await rpc<string>(W, "public.play_this_or_that($1, '{1,1,1,1,1}'::smallint[])", [g])).toBe("gone");
    await sweep();
    expect((await db.query("select 1 from public.games")).rows).toEqual([]);
    expect((await db.query("select 1 from private.game_moves")).rows).toEqual([]);
  });

  it("games disappear after 24 hours, like the chat", async () => {
    const g = (await start(W, "two_truths")).game_id!;
    await db.query("update public.games set expires_at = now() - interval '1 second'");
    expect(await state(W, g)).toBeNull();
    expect((await start(W, "two_truths")).game_id).not.toBe(g); // a fresh game can start
    await sweep();
    expect((await db.query<{ id: string }>("select id from public.games")).rows.map((r) => r.id)).not.toContain(g);
  });
});
