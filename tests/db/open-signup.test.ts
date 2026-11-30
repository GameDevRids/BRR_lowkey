import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { as, createAuthUser, errorOf, freshDb, istDateOffset, pgArray, type Db } from "./harness";

let db: Db;
const snippet = (name: string) => readFileSync(join(__dirname, "..", "..", "supabase", "snippets", name), "utf8");

const REAL = { id: "00000000-0000-4000-8000-0000000000a1", email: "ananya@northfield.test" };
const TEST = { id: "00000000-0000-4000-8000-0000000000b2", email: "kabir.tester@gmail.com" };
const TEST2 = { id: "00000000-0000-4000-8000-0000000000c3", email: "sam@yahoo.co.in" };

const hookAllows = (email: string) =>
  as(db, "supabase_auth_admin", null, (tx) =>
    tx.query<{ r: { error?: unknown } }>("select public.hook_before_user_created($1::jsonb) as r", [JSON.stringify({ user: { email } })]),
  ).then((r) => !r.rows[0].r.error);
const signupCollege = (email: string) =>
  as(db, "service_role", null, (tx) => tx.query<{ c: number | null }>("select public.signup_college($1) as c", [email])).then((r) => r.rows[0].c);
const until = () =>
  as(db, "service_role", null, (tx) => tx.query<{ u: string | null }>("select public.open_signup_until() as u")).then((r) => r.rows[0].u);
const account = (id: string) =>
  as(db, "authenticated", id, (tx) => tx.query<{ status: string; is_test: boolean; college_name: string }>("select status, is_test, college_name from public.my_account()")).then(
    (r) => r.rows[0],
  );

async function makeMember(p: { id: string; email: string }, gender: string, showMe: string[]) {
  await createAuthUser(db, p.id, p.email);
  await as(db, "authenticated", p.id, async (tx) => {
    await tx.query("select public.complete_onboarding($1::date, true, true, 'v1')", [istDateOffset(20)]);
    await tx.query("select public.save_my_profile($1, '', $2::public.gender, $3::public.gender[], '{}')", [p.email.split("@")[0], gender, pgArray(showMe)]);
  });
  await as(db, "service_role", null, (tx) =>
    tx.query("select public.register_photo($1, $2, 1080, 1350)", [p.id, `${p.id}/11111111-1111-4111-8111-111111111111.webp`]),
  );
}

beforeEach(async () => {
  db = await freshDb();
});

describe("testing mode off (the default)", () => {
  it("refuses non-college emails at every gate, as before", async () => {
    expect(await until()).toBeNull();
    expect(await hookAllows(TEST.email)).toBe(false);
    expect(await signupCollege(TEST.email)).toBeNull();
    expect(await errorOf(createAuthUser(db, TEST.id, TEST.email))).toMatch(/domain not allowed/);
    expect(await hookAllows(REAL.email)).toBe(true);
  });
});

describe("testing mode on", () => {
  beforeEach(async () => {
    await db.exec(snippet("test_signup_on.sql"));
  });

  it("lasts 7 days and is visible only to the server", async () => {
    const u = await until();
    expect(Math.round((Date.parse(u!) - Date.now()) / 86_400_000)).toBe(7);
    for (const role of ["anon", "authenticated"] as const) {
      expect(await errorOf(as(db, role, role === "anon" ? null : REAL.id, (tx) => tx.query("select public.open_signup_until()")))).toMatch(/permission denied/);
      expect(await errorOf(as(db, role, role === "anon" ? null : REAL.id, (tx) => tx.query("select * from private.settings")))).toMatch(/permission denied/);
    }
  });

  it("lets any email in, into the test college, flagged as a test account", async () => {
    expect(await hookAllows(TEST.email)).toBe(true);
    expect(await signupCollege(TEST.email)).toBe(1);
    await createAuthUser(db, TEST.id, TEST.email);
    expect(await account(TEST.id)).toEqual({ status: "pending", is_test: true, college_name: "Northfield College" });
  });

  it("keeps real college emails exactly as before", async () => {
    expect(await signupCollege("kabir@riverside.test")).toBe(2);
    await createAuthUser(db, REAL.id, REAL.email);
    expect(await account(REAL.id)).toMatchObject({ is_test: false, college_name: "Northfield College" });
  });

  it("still refuses banned emails and non-emails", async () => {
    await db.query("insert into private.ban_hashes (email_hash) values (private.email_hash($1))", [TEST.email]);
    expect(await hookAllows(TEST.email)).toBe(false);
    expect(await signupCollege(TEST.email)).toBeNull();
    expect(await hookAllows("not-an-email")).toBe(false);
  });

  it("still enforces the 18+ check on test accounts", async () => {
    await createAuthUser(db, TEST.id, TEST.email);
    const r = await as(db, "authenticated", TEST.id, (tx) =>
      tx.query<{ r: string }>("select public.complete_onboarding($1::date, true, true, 'v1') as r", [istDateOffset(17)]),
    );
    expect(r.rows[0].r).toBe("under_18");
  });

  it("test accounts use the app normally while it's on", async () => {
    await makeMember(TEST, "man", ["woman"]);
    await makeMember(REAL, "woman", ["man"]);
    const deck = await as(db, "authenticated", REAL.id, (tx) => tx.query<{ user_id: string }>("select user_id from public.get_deck()"));
    expect(deck.rows.map((x) => x.user_id)).toEqual([TEST.id]);
  });
});

describe("expiry and switching off", () => {
  beforeEach(async () => {
    await db.exec(snippet("test_signup_on.sql"));
    await makeMember(TEST, "man", ["woman"]);
    await makeMember(REAL, "woman", ["man"]);
  });

  it("switches itself off when the time passes, with no job needed", async () => {
    await db.query("update private.settings set test_signup_until = now() - interval '1 second'");
    expect(await until()).toBeNull();
    expect(await hookAllows(TEST2.email)).toBe(false);
    expect(await errorOf(createAuthUser(db, TEST2.id, TEST2.email))).toMatch(/domain not allowed/);
    // Existing test accounts are locked out and hidden; real ones are unaffected.
    expect((await account(TEST.id)).status).toBe("test_ended");
    expect((await account(REAL.id)).status).toBe("active");
    const deck = await as(db, "authenticated", REAL.id, (tx) => tx.query("select user_id from public.get_deck()"));
    expect(deck.rows).toEqual([]);
    const swipe = await as(db, "authenticated", TEST.id, (tx) => tx.query<{ r: { result: string } }>("select public.swipe($1, true) as r", [REAL.id]));
    expect(swipe.rows[0].r.result).toBe("not_member");
  });

  it("the off snippet turns it off at once", async () => {
    await db.exec(snippet("test_signup_off.sql"));
    expect(await until()).toBeNull();
    expect((await account(TEST.id)).status).toBe("test_ended");
  });
});

describe("removing test accounts before launch", () => {
  it("preview lists only test accounts; delete removes them, their data and queues their files", async () => {
    await db.exec(snippet("test_signup_on.sql"));
    await makeMember(TEST, "man", ["woman"]);
    await makeMember(REAL, "woman", ["man"]);
    await as(db, "authenticated", TEST.id, (tx) => tx.query("select public.swipe($1, true)", [REAL.id]));
    const m = await as(db, "authenticated", REAL.id, (tx) => tx.query<{ r: { match_id: string } }>("select public.swipe($1, true) as r", [TEST.id]));
    const match = m.rows[0].r.match_id;
    await as(db, "authenticated", REAL.id, (tx) => tx.query("select public.send_message($1, 'hi tester', '24h')", [match]));
    await as(db, "authenticated", REAL.id, (tx) => tx.query("select public.report_user($1, 'spam', 'test report')", [TEST.id]));

    const preview = await db.query<{ email: string; photos: number; matches: number; reports: number }>(snippet("test_accounts_preview.sql"));
    expect(preview.rows).toEqual([expect.objectContaining({ email: TEST.email })]);
    expect(Number(preview.rows[0].photos)).toBe(1);
    expect(Number(preview.rows[0].reports)).toBe(1);

    await db.exec(snippet("test_accounts_delete.sql"));
    expect((await db.query("select 1 from private.accounts where is_test")).rows).toEqual([]);
    expect((await db.query("select 1 from auth.users where id = $1", [TEST.id])).rows).toEqual([]);
    expect((await db.query("select 1 from public.matches")).rows).toEqual([]);
    expect((await db.query("select 1 from public.messages")).rows).toEqual([]);
    expect((await db.query("select 1 from private.reports")).rows).toEqual([]);
    const queued = await db.query<{ path: string }>("select path from private.media_deletions where bucket = 'photos'");
    expect(queued.rows.map((r) => r.path)).toEqual([`${TEST.id}/11111111-1111-4111-8111-111111111111.webp`]);
    // The real account and its photo stay.
    expect((await account(REAL.id)).status).toBe("active");
    expect((await db.query("select 1 from public.photos where user_id = $1", [REAL.id])).rows).toHaveLength(1);
  });
});

describe("password accounts (created by the server with app_metadata.lowkey_test)", () => {
  const PW = { lowkey_test: true };

  it("are always test accounts, even with a real college email", async () => {
    await db.exec(snippet("test_signup_on.sql"));
    await createAuthUser(db, REAL.id, REAL.email, PW);
    await createAuthUser(db, TEST.id, TEST.email, PW);
    expect(await account(REAL.id)).toMatchObject({ is_test: true, college_name: "Northfield College" });
    expect(await account(TEST.id)).toMatchObject({ is_test: true, college_name: "Northfield College" });
  });

  it("lock out when testing mode ends, college email or not", async () => {
    await db.exec(snippet("test_signup_on.sql"));
    await createAuthUser(db, REAL.id, REAL.email, PW);
    await db.exec(snippet("test_signup_off.sql"));
    expect((await account(REAL.id)).status).toBe("test_ended");
  });

  it("can't be created for a non-college email while testing mode is off", async () => {
    expect(await errorOf(createAuthUser(db, TEST.id, TEST.email, PW))).toMatch(/domain not allowed/);
  });

  it("users can't flag themselves: app_metadata is never readable or writable by them", async () => {
    await db.exec(snippet("test_signup_on.sql"));
    await createAuthUser(db, REAL.id, REAL.email);
    expect(await account(REAL.id)).toMatchObject({ is_test: false });
    expect(await errorOf(as(db, "authenticated", REAL.id, (tx) => tx.query("update auth.users set raw_app_meta_data = '{}'")))).toMatch(/permission denied/);
  });

  it("the 0009 rename leaves exactly one setting, off by default", async () => {
    const { rows } = await db.query("select test_signup_until from private.settings");
    expect(rows).toEqual([{ test_signup_until: null }]);
    expect(await errorOf(db.query("select open_signup_until from private.settings"))).toMatch(/does not exist/);
  });
});
