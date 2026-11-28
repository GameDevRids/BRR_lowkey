import { beforeEach, describe, expect, it } from "vitest";
import { as, createAuthUser, errorOf, freshDb, istDateOffset, pgArray, type Db } from "./harness";

let db: Db;

type Gender = "woman" | "man" | "nonbinary";
const W = { id: "00000000-0000-4000-8000-0000000000a1", email: "ananya@northfield.test", gender: "woman" as Gender, showMe: ["man", "nonbinary"] as Gender[] };
const M = { id: "00000000-0000-4000-8000-0000000000b2", email: "kabir@riverside.test", gender: "man" as Gender, showMe: ["woman"] as Gender[] };
const N = { id: "00000000-0000-4000-8000-0000000000d4", email: "sam@hillcrest.test", gender: "nonbinary" as Gender, showMe: ["woman"] as Gender[] };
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

async function matchOf(a: typeof W, b: typeof W): Promise<string> {
  await as(db, "authenticated", a.id, (tx) => tx.query("select public.swipe($1, true)", [b.id]));
  const r = await as(db, "authenticated", b.id, (tx) => tx.query<{ r: { match_id: string } }>("select public.swipe($1, true) as r", [a.id]));
  return r.rows[0].r.match_id;
}

const send = (who: typeof W, match: string, body: string, mode = "24h") =>
  as(db, "authenticated", who.id, (tx) =>
    tx.query<{ r: { result: string; id?: string } }>("select public.send_message($1, $2, $3) as r", [match, body, mode]),
  ).then((r) => r.rows[0].r);

const read = (who: typeof W) =>
  as(db, "authenticated", who.id, (tx) =>
    tx.query<{ id: string; body: string | null; mode: string; sender: string }>("select id, body, mode, sender from public.messages order by created_at"),
  ).then((r) => r.rows);

const voicePath = (match: string, n = 1) => `${match}/22222222-2222-4222-8222-${String(n).padStart(12, "0")}.webm`;
const registerVoice = (who: typeof W, match: string, path: string, mode = "24h") =>
  as(db, "service_role", null, (tx) =>
    tx.query<{ r: { result: string; id?: string } }>("select public.register_voice_message($1, $2, $3, 7000, $4) as r", [who.id, match, path, mode]),
  ).then((r) => r.rows[0].r);

const sweep = () =>
  as(db, "service_role", null, (tx) => tx.query<{ bucket: string; path: string }>("select * from public.sweep_expired()")).then((r) => r.rows);

let wm: string; // woman–man match
let wn: string; // woman–non-binary match

beforeEach(async () => {
  db = await freshDb();
  for (const p of [W, M, N, X]) await makeMember(p);
  wm = await matchOf(M, W);
  wn = await matchOf(N, W);
});

describe("sending", () => {
  it("in a woman–man match the man waits for her first message", async () => {
    expect((await send(M, wm, "hey")).result).toBe("not_your_move");
    expect((await send(W, wm, "canteen maggi or tapri chai?")).result).toBe("ok");
    expect((await send(M, wm, "chai, obviously")).result).toBe("ok");
    const { rows } = await db.query<{ opened: boolean }>("select opened_at is not null as opened from public.matches where id = $1", [wm]);
    expect(rows[0].opened).toBe(true);
  });

  it("in other matches either person can start", async () => {
    expect((await send(N, wn, "hi!")).result).toBe("ok");
  });

  it("refuses outsiders, overdue first moves, blocked matches and bad input", async () => {
    expect((await send(X, wm, "let me in")).result).toBe("no_match");
    expect((await send(W, wm, "   ")).result).toBe("bad_body");
    expect((await send(W, wm, "x".repeat(1001))).result).toBe("bad_body");
    expect((await send(W, wm, "hi", "forever")).result).toBe("bad_mode");
    await db.query("update public.matches set opener_deadline = now() - interval '1 minute' where id = $1", [wm]);
    expect((await send(W, wm, "too late?")).result).toBe("expired");
    await db.query("insert into public.blocks (blocker, blocked) values ($1, $2)", [W.id, N.id]);
    expect((await send(N, wn, "hello?")).result).toBe("blocked");
  });

  it("is rate limited to 30 a minute", async () => {
    for (let i = 0; i < 30; i++) expect((await send(N, wn, `m${i}`)).result).toBe("ok");
    expect((await send(N, wn, "one more")).result).toBe("rate_limited");
  });

  it("nobody can write messages directly", async () => {
    for (const sql of [
      `insert into public.messages (match_id, sender, kind, mode, body) values ('${wn}', '${N.id}', 'text', '24h', 'x')`,
      `update public.messages set expires_at = now() + interval '1 year'`,
      `delete from public.messages`,
    ]) {
      expect(await errorOf(as(db, "authenticated", N.id, (tx) => tx.query(sql))), sql).toMatch(/permission denied/);
    }
  });
});

describe("reading", () => {
  beforeEach(async () => {
    await send(W, wm, "hello Kabir");
    await send(N, wn, "hello Ananya");
  });

  it("each person sees only their own matches' messages", async () => {
    expect((await read(M)).map((m) => m.body)).toEqual(["hello Kabir"]);
    expect((await read(N)).map((m) => m.body)).toEqual(["hello Ananya"]);
    expect((await read(W)).map((m) => m.body).sort()).toEqual(["hello Ananya", "hello Kabir"]);
    expect(await read(X)).toEqual([]);
    expect(await errorOf(as(db, "anon", null, (tx) => tx.query("select * from public.messages")))).toMatch(/permission denied/);
  });

  it("a message is hidden the moment it is 24 hours old, before any sweep", async () => {
    await db.query("update public.messages set expires_at = now() - interval '1 second' where body = 'hello Kabir'");
    expect(await read(M)).toEqual([]);
  });

  it("blocking hides the whole conversation from both people", async () => {
    await db.query("insert into public.blocks (blocker, blocked) values ($1, $2)", [M.id, W.id]);
    expect(await read(M)).toEqual([]);
    expect((await read(W)).map((m) => m.body)).toEqual(["hello Ananya"]);
  });
});

describe("view-once", () => {
  let id: string;
  beforeEach(async () => {
    id = (await send(N, wn, "fest on Friday? 👀", "once")).id!;
  });

  const open = (who: typeof W) =>
    as(db, "authenticated", who.id, (tx) => tx.query<{ r: { kind: string; body: string } | null }>("select public.open_view_once($1) as r", [id])).then(
      (r) => r.rows[0].r,
    );

  it("the content is never in the readable row", async () => {
    expect(await read(W)).toEqual([{ id, body: null, mode: "once", sender: N.id }]);
    expect(await errorOf(as(db, "authenticated", W.id, (tx) => tx.query("select * from private.once_payloads")))).toMatch(/permission denied/);
  });

  it("only the recipient can open it, only once, and it is then gone for both", async () => {
    expect(await open(N)).toBeNull(); // the sender can't
    expect(await open(X)).toBeNull(); // an outsider can't
    expect(await open(W)).toMatchObject({ kind: "text", body: "fest on Friday? 👀" });
    expect(await open(W)).toBeNull();
    expect(await read(W)).toEqual([]);
    expect(await read(N)).toEqual([]);
    const { rows } = await db.query("select count(*)::int as n from private.once_payloads");
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("an unopened view-once message expires after 24 hours", async () => {
    await db.query("update public.messages set expires_at = now() - interval '1 second'");
    expect(await open(W)).toBeNull();
  });
});

describe("voice notes", () => {
  it("are registered only by the server, with the same rules as text", async () => {
    expect(
      await errorOf(as(db, "authenticated", N.id, (tx) => tx.query(`select public.register_voice_message('${N.id}', '${wn}', '${voicePath(wn)}', 1, '24h')`))),
    ).toMatch(/permission denied/);
    expect((await registerVoice(M, wm, voicePath(wm))).result).toBe("not_your_move");
    expect((await registerVoice(X, wm, voicePath(wm))).result).toBe("no_match");
    expect((await registerVoice(N, wn, `${wm}/22222222-2222-4222-8222-000000000001.webm`)).result).toBe("bad_path");
    expect((await registerVoice(N, wn, "../../etc/passwd")).result).toBe("bad_path");
    expect((await registerVoice(N, wn, voicePath(wn))).result).toBe("ok");
  });

  it("only people in the match get the path to sign", async () => {
    const msg = (await registerVoice(N, wn, voicePath(wn))).id!;
    const pathFor = (who: typeof W) =>
      as(db, "authenticated", who.id, (tx) => tx.query<{ p: string | null }>("select public.voice_path_for($1) as p", [msg])).then((r) => r.rows[0].p);
    expect(await pathFor(W)).toBe(voicePath(wn));
    expect(await pathFor(X)).toBeNull();
  });

  it("a view-once voice note's file is kept 2 minutes after opening, then deleted", async () => {
    const msg = (await registerVoice(N, wn, voicePath(wn, 2), "once")).id!;
    const opened = await as(db, "authenticated", W.id, (tx) =>
      tx.query<{ r: { kind: string; media_path: string } }>("select public.open_view_once($1) as r", [msg]),
    );
    expect(opened.rows[0].r).toMatchObject({ kind: "voice", media_path: voicePath(wn, 2) });
    expect(await sweep()).toEqual([]); // not due yet
    await db.query("update private.media_deletions set not_before = now() - interval '1 second'");
    expect(await sweep()).toEqual([{ bucket: "voice", path: voicePath(wn, 2) }]);
  });
});

describe("the sweep", () => {
  it("deletes expired messages and their files, and everything in expired matches", async () => {
    await send(N, wn, "old news");
    await registerVoice(N, wn, voicePath(wn, 3));
    await registerVoice(N, wn, voicePath(wn, 4), "once");
    await send(N, wn, "still fresh");
    await db.query("update public.messages set expires_at = now() - interval '1 second' where body is distinct from 'still fresh'");
    // The woman never messaged Kabir, and her 24 hours are up.
    await db.query("update public.matches set opener_deadline = now() - interval '1 minute' where id = $1", [wm]);

    const due = await sweep();
    expect(due.map((d) => d.path).sort()).toEqual([voicePath(wn, 3), voicePath(wn, 4)].sort());
    const left = await db.query<{ body: string }>("select body from public.messages");
    expect(left.rows).toEqual([{ body: "still fresh" }]);
    const status = await db.query<{ status: string }>("select status::text from public.matches where id = $1", [wm]);
    expect(status.rows[0].status).toBe("expired");

    // Once the server has deleted the files they leave the queue.
    for (const d of due) await as(db, "service_role", null, (tx) => tx.query("select public.media_deleted($1, $2)", [d.bucket, d.path]));
    expect(await sweep()).toEqual([]);
  });

  it("is server-only", async () => {
    expect(await errorOf(as(db, "authenticated", W.id, (tx) => tx.query("select * from public.sweep_expired()")))).toMatch(/permission denied/);
  });

  it("the voice bucket is private", async () => {
    const { rows } = await db.query("select public from storage.buckets where id = 'voice'");
    expect(rows).toEqual([{ public: false }]);
  });
});
