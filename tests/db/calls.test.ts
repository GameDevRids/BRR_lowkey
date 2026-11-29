import { beforeEach, describe, expect, it } from "vitest";
import { as, createAuthUser, errorOf, freshDb, istDateOffset, pgArray, type Db } from "./harness";

let db: Db;

type Gender = "woman" | "man" | "nonbinary";
const W = { id: "00000000-0000-4000-8000-0000000000a1", email: "ananya@northfield.test", gender: "woman" as Gender, showMe: ["man"] as Gender[] };
const M = { id: "00000000-0000-4000-8000-0000000000b2", email: "kabir@riverside.test", gender: "man" as Gender, showMe: ["woman"] as Gender[] };
const X = { id: "00000000-0000-4000-8000-0000000000c3", email: "arjun@northfield.test", gender: "man" as Gender, showMe: ["woman"] as Gender[] };

async function makeMember(p: typeof W) {
  await createAuthUser(db, p.id, p.email);
  await as(db, "authenticated", p.id, async (tx) => {
    await tx.query("select public.complete_onboarding($1::date, true, true, 'v1')", [istDateOffset(20)]);
    await tx.query("select public.save_my_profile($1, '', $2::public.gender, $3::public.gender[], '{}')", [p.email.split("@")[0], p.gender, pgArray(p.showMe)]);
  });
  await as(db, "service_role", null, (tx) =>
    tx.query("select public.register_photo($1, $2, 1080, 1350)", [p.id, `${p.id}/11111111-1111-4111-8111-111111111111.webp`]),
  );
}

type R = { result: string; call_id?: string; role?: string; match_id?: string };
const rpc = <T,>(who: { id: string }, sql: string, args: unknown[]) =>
  as(db, "authenticated", who.id, (tx) => tx.query<{ r: T }>(`select ${sql} as r`, args)).then((r) => r.rows[0].r);
const start = (who: { id: string }) => rpc<R>(who, "public.start_call($1)", [match]);
const answer = (who: { id: string }, call: string) => rpc<R>(who, "public.answer_call($1)", [call]);
const end = (who: { id: string }, call: string) => rpc<string | null>(who, "public.end_call($1)", [call]);

let match: string;
beforeEach(async () => {
  db = await freshDb();
  for (const p of [W, M, X]) await makeMember(p);
  await rpc(M, "public.swipe($1, true)", [W.id]);
  const r = await rpc<{ match_id: string }>(W, "public.swipe($1, true)", [M.id]);
  match = r.match_id;
});

describe("starting a call", () => {
  it("needs messaging to have started (so she has made the first move)", async () => {
    expect((await start(M)).result).toBe("not_started");
    expect((await start(W)).result).toBe("not_started");
    await rpc(W, "public.send_message($1, 'hi', '24h')", [match]);
    expect(await start(M)).toMatchObject({ result: "ok", role: "caller" });
  });

  it("refuses outsiders, blocked and expired matches", async () => {
    await rpc(W, "public.send_message($1, 'hi', '24h')", [match]);
    expect((await start(X)).result).toBe("no_match");
    await db.query("insert into public.blocks (blocker, blocked) values ($1, $2)", [W.id, M.id]);
    expect((await start(M)).result).toBe("blocked");
    await db.query("delete from public.blocks");
    await db.query("update public.matches set status = 'expired'");
    expect((await start(M)).result).toBe("expired");
  });

  it("two people pressing call at once share one call", async () => {
    await rpc(W, "public.send_message($1, 'hi', '24h')", [match]);
    const a = await start(M);
    const b = await start(W);
    expect(b).toMatchObject({ result: "ok", call_id: a.call_id, role: "callee" });
    // The second press answers the ring, so the call doesn't later turn "missed".
    const { rows } = await db.query<{ status: string }>("select status::text from public.calls");
    expect(rows).toEqual([{ status: "active" }]);
  });
});

describe("answering and ending", () => {
  let call: string;
  beforeEach(async () => {
    await rpc(W, "public.send_message($1, 'hi', '24h')", [match]);
    call = (await start(M)).call_id!;
  });

  it("only the callee can answer, and only while it rings", async () => {
    expect((await answer(X, call)).result).toBe("gone");
    expect((await answer(M, call)).result).toBe("gone"); // the caller can't 'answer'
    expect(await answer(W, call)).toMatchObject({ result: "ok", match_id: match });
    expect(await end(W, call)).toBe("ended");
    expect((await answer(W, call)).result).toBe("gone");
  });

  it("a ring nobody answers within 45 seconds is missed", async () => {
    await db.query("update public.calls set started_at = now() - interval '46 seconds'");
    expect((await answer(W, call)).result).toBe("gone");
    const fresh = await start(M);
    expect(fresh.call_id).not.toBe(call);
    const { rows } = await db.query<{ status: string }>("select status::text from public.calls where id = $1", [call]);
    expect(rows[0].status).toBe("missed");
  });

  it("declining and cancelling are recorded as such", async () => {
    expect(await end(W, call)).toBe("declined");
    const again = (await start(M)).call_id!;
    expect(await end(M, again)).toBe("missed");
    expect(await end(X, again)).toBeNull();
  });

  it("the caller may join the room only while the call is live", async () => {
    const ok = () => rpc<string | null>(M, "public.caller_room_ok($1)", [call]);
    expect(await ok()).toBe(match);
    expect(await rpc<string | null>(X, "public.caller_room_ok($1)", [call])).toBeNull();
    await end(M, call);
    expect(await ok()).toBeNull();
  });

  it("blocking mid-call stops anyone rejoining", async () => {
    await answer(W, call);
    await db.query("insert into public.blocks (blocker, blocked) values ($1, $2)", [W.id, M.id]);
    expect((await answer(W, call)).result).toBe("blocked");
    expect(await rpc<string | null>(M, "public.caller_room_ok($1)", [call])).toBeNull();
  });
});

describe("call privacy and cleanup", () => {
  let call: string;
  beforeEach(async () => {
    await rpc(W, "public.send_message($1, 'hi', '24h')", [match]);
    call = (await start(M)).call_id!;
  });

  it("only the two people can see the call", async () => {
    const seen = (who: { id: string }) => as(db, "authenticated", who.id, (tx) => tx.query("select id from public.calls")).then((r) => r.rows.length);
    expect(await seen(W)).toBe(1);
    expect(await seen(M)).toBe(1);
    expect(await seen(X)).toBe(0);
    expect(await errorOf(as(db, "anon", null, (tx) => tx.query("select * from public.calls")))).toMatch(/permission denied/);
  });

  it("nobody can write calls directly or call the webhook function", async () => {
    for (const sql of [
      `insert into public.calls (match_id, caller, callee) values ('${match}', '${M.id}', '${W.id}')`,
      `update public.calls set status = 'active'`,
      `delete from public.calls`,
      `select public.call_room_finished('${call}')`,
    ]) {
      expect(await errorOf(as(db, "authenticated", M.id, (tx) => tx.query(sql))), sql).toMatch(/permission denied/);
    }
  });

  it("the webhook closes the call; the sweep deletes metadata after 30 days", async () => {
    await answer(W, call);
    await as(db, "service_role", null, (tx) => tx.query("select public.call_room_finished($1)", [call]));
    const { rows } = await db.query<{ status: string }>("select status::text from public.calls");
    expect(rows[0].status).toBe("ended");
    await db.query("update public.calls set started_at = now() - interval '31 days'");
    await as(db, "service_role", null, (tx) => tx.query("select * from public.sweep_expired()"));
    expect((await db.query("select * from public.calls")).rows).toEqual([]);
  });

  it("call starts are rate limited", async () => {
    await end(M, call);
    for (let i = 0; i < 19; i++) {
      const c = await start(M);
      expect(c.result).toBe("ok");
      await end(M, c.call_id!);
    }
    expect((await start(M)).result).toBe("rate_limited");
  });
});
