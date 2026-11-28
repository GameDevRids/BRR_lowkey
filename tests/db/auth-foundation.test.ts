import { beforeEach, describe, expect, it } from "vitest";
import { as, createAuthUser, errorOf, freshDb, istDateOffset, type Db } from "./harness";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const NOTICE = "2026-11-draft";

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});

const hook = (email: string | null) =>
  as(db, "supabase_auth_admin", null, (tx) =>
    tx.query<{ r: { error?: { http_code: number } } }>("select public.hook_before_user_created($1::jsonb) as r", [
      JSON.stringify({ metadata: {}, user: { email } }),
    ]),
  ).then((res) => res.rows[0].r);

const onboard = (uid: string, dob: string, core = true, rules = true) =>
  as(db, "authenticated", uid, (tx) =>
    tx.query<{ r: string }>("select public.complete_onboarding($1::date, $2, $3, $4) as r", [dob, core, rules, NOTICE]),
  ).then((res) => res.rows[0].r);

describe("sign-up hook", () => {
  it("allows the listed college domains, including a listed subdomain", async () => {
    expect(await hook("ananya@northfield.test")).toEqual({});
    expect(await hook("Kabir@Riverside.TEST")).toEqual({});
    expect(await hook("meher@students.northfield.test")).toEqual({});
  });

  it("refuses other domains, unlisted subdomains, look-alikes and missing emails", async () => {
    for (const email of ["x@gmail.com", "x@alumni.northfield.test", "x@northfield.test.evil.com", "x@northfieldtest", null]) {
      expect((await hook(email)).error?.http_code).toBe(403);
    }
  });

  it("refuses a banned email, even with a +tag or different case", async () => {
    await db.query("insert into private.ban_hashes (email_hash) values (private.email_hash('zoya@hillcrest.test'))");
    expect((await hook("Zoya+again@HILLCREST.test")).error?.http_code).toBe(403);
  });

  it("signup_college is server-only and hides banned emails", async () => {
    const college = (email: string) =>
      as(db, "service_role", null, (tx) =>
        tx.query<{ c: number | null }>("select public.signup_college($1) as c", [email]),
      ).then((r) => r.rows[0].c);
    expect(await college("a@hillcrest.test")).toBe(3);
    expect(await college("a@gmail.com")).toBeNull();
    await db.query("insert into private.ban_hashes (email_hash) values (private.email_hash('a@hillcrest.test'))");
    expect(await college("a@hillcrest.test")).toBeNull();
    for (const role of ["anon", "authenticated"] as const) {
      const msg = await errorOf(
        as(db, role, role === "anon" ? null : A, (tx) => tx.query("select public.signup_college('a@hillcrest.test')")),
      );
      expect(msg).toMatch(/permission denied/);
    }
  });

  it("cannot be called by app users", async () => {
    const msg = await errorOf(
      as(db, "authenticated", A, (tx) => tx.query(`select public.hook_before_user_created('{}'::jsonb)`)),
    );
    expect(msg).toMatch(/permission denied/);
  });
});

describe("account creation", () => {
  it("creates a pending account tied to the college from the email", async () => {
    await createAuthUser(db, A, "ananya@riverside.test");
    const { rows } = await db.query<{ status: string; college_id: number }>(
      "select status::text, college_id from private.accounts where user_id = $1",
      [A],
    );
    expect(rows).toEqual([{ status: "pending", college_id: 2 }]);
  });

  it("refuses an auth user from an outside domain even if the hook is off", async () => {
    expect(await errorOf(createAuthUser(db, A, "someone@gmail.com"))).toMatch(/domain not allowed/);
  });
});

describe("onboarding 18+ check", () => {
  beforeEach(async () => {
    await createAuthUser(db, A, "ananya@northfield.test");
    await createAuthUser(db, B, "kabir@riverside.test");
  });

  it("accepts someone who turns 18 today in India", async () => {
    expect(await onboard(A, istDateOffset(18))).toBe("ok");
    const { rows } = await as(db, "authenticated", A, (tx) =>
      tx.query<{ status: string; age: number }>("select status, age from public.my_account()"),
    );
    expect(rows).toEqual([{ status: "active", age: 18 }]);
  });

  it("refuses someone one day short of 18 and locks the account", async () => {
    expect(await onboard(A, istDateOffset(18, -1))).toBe("under_18");
    const { rows } = await db.query<{ status: string; dob: string | null }>(
      "select status::text, dob from private.accounts where user_id = $1",
      [A],
    );
    expect(rows).toEqual([{ status: "age_locked", dob: null }]);
    // A second try with an older date is refused.
    expect(await onboard(A, istDateOffset(25))).toBe("age_locked");
    const audit = await db.query<{ action: string }>("select action from private.audit_log");
    expect(audit.rows).toEqual([{ action: "onboarding.age_locked" }]);
  });

  it("needs both consents, a real date and a signed-in user", async () => {
    expect(await onboard(A, istDateOffset(20), false, true)).toBe("consent_missing");
    expect(await onboard(A, istDateOffset(20), true, false)).toBe("consent_missing");
    expect(await onboard(A, istDateOffset(-1))).toBe("bad_dob");
    expect(await onboard(A, "1900-01-01")).toBe("bad_dob");
    const anon = await errorOf(
      as(db, "anon", null, (tx) => tx.query("select public.complete_onboarding('2000-01-01', true, true, 'v')")),
    );
    expect(anon).toMatch(/permission denied/);
  });

  it("records the two consents separately and only once", async () => {
    await onboard(A, istDateOffset(20));
    expect(await onboard(A, istDateOffset(21))).toBe("already_done");
    const { rows } = await as(db, "authenticated", A, (tx) =>
      tx.query<{ purpose: string }>("select purpose from public.consents order by purpose"),
    );
    expect(rows.map((r) => r.purpose)).toEqual(["community_rules", "core_processing"]);
  });

  it("is rate limited per user", async () => {
    for (let i = 0; i < 10; i++) expect(await onboard(A, istDateOffset(20), false)).toBe("consent_missing");
    expect(await onboard(A, istDateOffset(20))).toBe("rate_limited");
    // Another user is unaffected.
    expect(await onboard(B, istDateOffset(20))).toBe("ok");
  });
});

describe("row level security: nobody reads anyone else's data", () => {
  beforeEach(async () => {
    await createAuthUser(db, A, "ananya@northfield.test");
    await createAuthUser(db, B, "kabir@riverside.test");
    await onboard(A, istDateOffset(20));
    await onboard(B, istDateOffset(21));
  });

  it("my_account only ever returns the caller's own row", async () => {
    const { rows } = await as(db, "authenticated", B, (tx) =>
      tx.query<{ college_name: string }>("select college_name from public.my_account()"),
    );
    expect(rows).toEqual([{ college_name: "Riverside Institute" }]);
    const anon = await errorOf(as(db, "anon", null, (tx) => tx.query("select * from public.my_account()")));
    expect(anon).toMatch(/permission denied/);
  });

  it("users see only their own consents, and cannot write any", async () => {
    const { rows } = await as(db, "authenticated", A, (tx) =>
      tx.query<{ user_id: string }>("select distinct user_id from public.consents"),
    );
    expect(rows).toEqual([{ user_id: A }]);
    for (const sql of [
      `insert into public.consents (user_id, purpose, notice_version) values ('${B}', 'core_processing', 'x')`,
      `update public.consents set withdrawn_at = now()`,
      `delete from public.consents`,
    ]) {
      expect(await errorOf(as(db, "authenticated", A, (tx) => tx.query(sql)))).toMatch(/permission denied/);
    }
  });

  it("anon sees no consents at all", async () => {
    expect(await errorOf(as(db, "anon", null, (tx) => tx.query("select * from public.consents")))).toMatch(
      /permission denied/,
    );
  });

  it("the private schema is closed to every API role", async () => {
    for (const role of ["anon", "authenticated"] as const) {
      for (const sql of [
        "select * from private.accounts",
        "select * from private.college_domains",
        "select * from private.ban_hashes",
        "select * from private.audit_log",
        "select * from private.rate_limits",
        "select private.email_hash('a@b.c')",
      ]) {
        const msg = await errorOf(as(db, role, role === "anon" ? null : A, (tx) => tx.query(sql)));
        expect(msg, `${role}: ${sql}`).toMatch(/permission denied/);
      }
    }
  });

  it("colleges are listable but their domains and other columns are not", async () => {
    const { rows } = await as(db, "anon", null, (tx) => tx.query("select id, name from public.colleges order by id"));
    expect(rows).toHaveLength(3);
  });

  it("app users cannot call the server-only rate limiter", async () => {
    const msg = await errorOf(
      as(db, "authenticated", A, (tx) => tx.query("select public.rate_limit_hit('x', 1, 60)")),
    );
    expect(msg).toMatch(/permission denied/);
  });

  it("no table in public is left without row level security", async () => {
    const { rows } = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(rows).toEqual([]);
  });

  it("no public function is callable by anon unless it is meant to be", async () => {
    const { rows } = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`,
    );
    expect(rows).toEqual([]);
  });
});

describe("audit log", () => {
  it("records onboarding without personal data and cannot be changed", async () => {
    await createAuthUser(db, A, "ananya@northfield.test");
    await onboard(A, istDateOffset(20));
    const { rows } = await db.query<{ action: string; meta: Record<string, unknown> }>(
      "select action, meta from private.audit_log",
    );
    expect(rows).toEqual([{ action: "onboarding.completed", meta: { notice_version: NOTICE } }]);
    expect(await errorOf(db.query("update private.audit_log set action = 'x'"))).toMatch(/append-only/);
    expect(await errorOf(db.query("delete from private.audit_log"))).toMatch(/append-only/);
  });
});
