import { beforeEach, describe, expect, it } from "vitest";
import { as, createAuthUser, errorOf, freshDb, istDateOffset, pgArray, type Db } from "./harness";

let db: Db;

type Gender = "woman" | "man" | "nonbinary";
type P = { id: string; email: string; gender: Gender; showMe: Gender[] };
const W: P = { id: "00000000-0000-4000-8000-0000000000a1", email: "ananya@northfield.test", gender: "woman", showMe: ["man"] };
const M: P = { id: "00000000-0000-4000-8000-0000000000b2", email: "kabir@riverside.test", gender: "man", showMe: ["woman"] };
const X: P = { id: "00000000-0000-4000-8000-0000000000c3", email: "arjun@northfield.test", gender: "man", showMe: ["woman"] };
const STAFF: P = { id: "00000000-0000-4000-8000-0000000000e5", email: "mod@hillcrest.test", gender: "nonbinary", showMe: ["nonbinary"] };

async function makeMember(p: P) {
  await createAuthUser(db, p.id, p.email);
  await as(db, "authenticated", p.id, async (tx) => {
    await tx.query("select public.complete_onboarding($1::date, true, true, 'v1')", [istDateOffset(20)]);
    await tx.query("select public.save_my_profile($1, 'hello', $2::public.gender, $3::public.gender[], '{}')", [p.email.split("@")[0], p.gender, pgArray(p.showMe)]);
  });
  await as(db, "service_role", null, (tx) =>
    tx.query("select public.register_photo($1, $2, 1080, 1350)", [p.id, `${p.id}/11111111-1111-4111-8111-111111111111.webp`]),
  );
}

const rpc = <T,>(who: P, sql: string, args: unknown[] = [], claims: Record<string, unknown> = {}) =>
  as(db, "authenticated", who.id, (tx) => tx.query<{ r: T }>(`select ${sql} as r`, args), claims).then((r) => r.rows[0].r);
const staff = <T,>(sql: string, args: unknown[] = [], aal = "aal2") => rpc<T>(STAFF, sql, args, { aal });
const staffRows = <T,>(sql: string, args: unknown[] = [], aal = "aal2") =>
  as(db, "authenticated", STAFF.id, (tx) => tx.query<T>(sql, args), { aal }).then((r) => r.rows);
const deck = (who: P) =>
  as(db, "authenticated", who.id, (tx) => tx.query<{ user_id: string }>("select user_id from public.get_deck(null, '{}', 10)")).then((r) => r.rows.map((x) => x.user_id));

let match: string;
beforeEach(async () => {
  db = await freshDb();
  for (const p of [W, M, X, STAFF]) await makeMember(p);
  await db.query("insert into private.staff (user_id, role) values ($1, 'moderator')", [STAFF.id]);
  await rpc(M, "public.swipe($1, true)", [W.id]);
  match = (await rpc<{ match_id: string }>(W, "public.swipe($1, true)", [M.id])).match_id;
  await rpc(W, "public.send_message($1, 'hi Kabir', '24h')", [match]);
  await rpc(M, "public.send_message($1, 'send me pics or else', '24h')", [match]);
});

describe("visibility switches", () => {
  it("pause and hide-own-college change only my own profile", async () => {
    expect(await rpc(W, "public.set_visibility(true, null)")).toBe(true);
    expect(await deck(X)).not.toContain(W.id);
    await rpc(W, "public.set_visibility(false, true)");
    expect(await deck(X)).not.toContain(W.id); // Arjun is also at Northfield
    const { rows } = await db.query<{ paused: boolean; hide_own_college: boolean }>(
      "select paused, hide_own_college from public.profiles where user_id = $1",
      [M.id],
    );
    expect(rows[0]).toEqual({ paused: false, hide_own_college: false });
  });
});

describe("blocking", () => {
  it("ends the match and any live call, and hides both people from each other", async () => {
    const call = (await rpc<{ call_id: string }>(M, "public.start_call($1)", [match])).call_id;
    const r = await rpc<{ result: string; calls: string[] }>(W, "public.block_user($1)", [M.id]);
    expect(r).toEqual({ result: "ok", calls: [call] });
    const m = await db.query<{ status: string }>("select status::text from public.matches where id = $1", [match]);
    expect(m.rows[0].status).toBe("unmatched");
    expect((await rpc<{ result: string }>(M, "public.send_message($1, 'hello?', '24h')", [match])).result).not.toBe("ok");
  });

  it("can't be used to probe ids of strangers", async () => {
    const stranger = "00000000-0000-4000-8000-000000000999";
    expect(await rpc(W, "public.block_user($1)", [stranger])).toEqual({ result: "ok", calls: [] });
    expect((await db.query("select * from public.blocks where blocked = $1", [stranger])).rows).toEqual([]);
  });
});

describe("reporting", () => {
  it("files a report with an evidence snapshot, blocks, and tells the reported person nothing", async () => {
    const r = await rpc<{ result: string; report_id: string; copy: { bucket: string; path: string }[] }>(
      W,
      "public.report_user($1, 'harassment', 'He keeps pressuring me')",
      [M.id],
    );
    expect(r.result).toBe("ok");
    expect(r.copy).toEqual([{ bucket: "photos", path: `${M.id}/11111111-1111-4111-8111-111111111111.webp` }]);
    const ev = await db.query<{ snapshot: { profile: { nickname: string }; messages: { from: string; body: string }[] } }>(
      "select snapshot from private.report_evidence where report_id = $1",
      [r.report_id],
    );
    expect(ev.rows[0].snapshot.profile.nickname).toBe("kabir");
    expect(ev.rows[0].snapshot.messages.map((x) => [x.from, x.body])).toEqual([
      ["reporter", "hi Kabir"],
      ["reported", "send me pics or else"],
    ]);
    expect((await db.query("select * from public.blocks where blocker = $1 and blocked = $2", [W.id, M.id])).rows).toHaveLength(1);
    // Neither person (nor anyone else) can read reports.
    for (const who of [W, M, X]) {
      expect(await errorOf(as(db, "authenticated", who.id, (tx) => tx.query("select * from private.reports")))).toMatch(/permission denied/);
    }
  });

  it("evidence survives the chat disappearing and the reported account being deleted", async () => {
    const r = await rpc<{ report_id: string }>(W, "public.report_user($1, 'harassment', '')", [M.id]);
    await db.query("update public.messages set expires_at = now() - interval '1 second'");
    await as(db, "service_role", null, (tx) => tx.query("select * from public.sweep_expired()"));
    await db.query("delete from auth.users where id = $1", [M.id]);
    const { rows } = await db.query<{ reported: string | null; reported_ref: string; n: number }>(
      "select r.reported, r.reported_ref, jsonb_array_length(e.snapshot -> 'messages') as n from private.reports r join private.report_evidence e on e.report_id = r.id where r.id = $1",
      [r.report_id],
    );
    expect(rows[0].reported).toBeNull();
    expect(rows[0].reported_ref).toMatch(/^U-[0-9a-f]{12}$/);
    expect(rows[0].n).toBe(2);
  });

  it("an intimate-image report goes to the 2-hour urgent queue and hides the reported profile", async () => {
    const MEHER: P = { id: "00000000-0000-4000-8000-0000000000f6", email: "meher@hillcrest.test", gender: "woman", showMe: ["man"] };
    await makeMember(MEHER);
    expect(await deck(MEHER)).toContain(M.id);
    await rpc(W, "public.report_user($1, 'intimate_image', 'Shared a morphed photo of me')", [M.id]);
    expect(await deck(MEHER)).not.toContain(M.id);
    const { rows } = await db.query<{ category: string; mins: number }>(
      "select category, round(extract(epoch from due_at - created_at) / 60) as mins from private.reports",
    );
    expect(rows[0]).toMatchObject({ category: "ncii" });
    expect(Number(rows[0].mins)).toBe(120);
    const hold = await db.query<{ safety_hold: boolean }>("select safety_hold from public.profiles where user_id = $1", [M.id]);
    expect(hold.rows[0].safety_hold).toBe(true);
  });

  it("refuses strangers and bad input", async () => {
    expect((await rpc<{ result: string }>(W, "public.report_user($1, 'spam', '')", ["00000000-0000-4000-8000-000000000999"])).result).toBe("not_found");
    expect((await rpc<{ result: string }>(W, "public.report_user($1, 'spam', $2)", [M.id, "x".repeat(1001)])).result).toBe("bad_details");
  });
});

describe("grievances", () => {
  it("signed-in users file and track their own; the tracking code is never stored", async () => {
    const r = await rpc<{ result: string; ticket: string; tracking_code: string }>(W, "public.file_grievance('content', 'A profile is using my photos without consent')");
    expect(r.ticket).toMatch(/^LK-\d{4}-\d{6}$/);
    const stored = await db.query<{ tracking_hash: string }>("select tracking_hash from private.grievances");
    expect(stored.rows[0].tracking_hash).not.toContain(r.tracking_code);
    const mine = await as(db, "authenticated", W.id, (tx) => tx.query("select ticket from public.my_grievances()"));
    expect(mine.rows).toEqual([{ ticket: r.ticket }]);
    const theirs = await as(db, "authenticated", M.id, (tx) => tx.query("select ticket from public.my_grievances()"));
    expect(theirs.rows).toEqual([]);
    const status = (code: string) =>
      as(db, "service_role", null, (tx) => tx.query<{ r: { status: string } | null }>("select public.grievance_status($1, $2) as r", [r.ticket, code])).then((x) => x.rows[0].r);
    expect((await status(r.tracking_code))?.status).toBe("open");
    expect(await status("wrong-code")).toBeNull();
  });

  it("public filing is server-only and checks the reply address", async () => {
    expect(await errorOf(as(db, "anon", null, (tx) => tx.query("select public.file_public_grievance('content', 'a@b.co', 'description here')")))).toMatch(/permission denied/);
    const bad = await as(db, "service_role", null, (tx) => tx.query<{ r: { result: string } }>("select public.file_public_grievance('content', 'not-an-email', 'description here') as r"));
    expect(bad.rows[0].r.result).toBe("bad_contact");
  });

  it("government and court orders get a 3-hour clock from receipt", async () => {
    await db.query("update private.staff set role = 'grievance_officer'");
    const r = await staff<{ result: string; ticket: string }>("public.admin_log_order('government', 'MeitY/2026/123', 'Remove profile X', now() - interval '30 minutes')");
    expect(r.result).toBe("ok");
    const { rows } = await db.query<{ hours: number; urgent: boolean }>(
      "select round(extract(epoch from g.resolve_due - g.received_at) / 3600) as hours, d.urgent from private.grievances g join private.deadlines d using (category)",
    );
    expect(Number(rows[0].hours)).toBe(3);
    expect(rows[0].urgent).toBe(true);
  });
});

describe("admin access", () => {
  let report: string;
  beforeEach(async () => {
    report = (await rpc<{ report_id: string }>(W, "public.report_user($1, 'harassment', 'please review')", [M.id])).report_id;
  });

  it("needs a staff role AND a two-factor session", async () => {
    expect(await errorOf(staffRows("select * from public.admin_queue()", [], "aal1"))).toMatch(/Not allowed/);
    expect(await errorOf(as(db, "authenticated", X.id, (tx) => tx.query("select * from public.admin_queue()"), { aal: "aal2" }))).toMatch(/Not allowed/);
    expect(await errorOf(as(db, "anon", null, (tx) => tx.query("select * from public.admin_queue()")))).toMatch(/permission denied/);
    const queue = await staffRows<{ kind: string; id: string }>("select kind, id from public.admin_queue()");
    expect(queue).toEqual([{ kind: "report", id: report }]);
  });

  it("viewing evidence and every decision are audited", async () => {
    const r = await staff<{ snapshot: unknown }>("public.admin_report($1)", [report]);
    expect(r.snapshot).toBeTruthy();
    expect(await staff("public.admin_update_report($1, 'actioned', 'Warned and banned')", [report])).toBe(true);
    const log = await db.query<{ action: string }>("select action from private.audit_log where actor = $1 and action like 'report.%' order by id", [STAFF.id]);
    expect(log.rows.map((x) => x.action)).toEqual(["report.viewed", "report.actioned"]);
    const kept = await db.query<{ days: number }>("select round(extract(epoch from retain_until - closed_at) / 86400) as days from private.reports");
    expect(Number(kept.rows[0].days)).toBe(180);
  });

  it("moderators can't read the audit log; admins can", async () => {
    expect(await errorOf(staffRows("select * from public.admin_audit_log()"))).toMatch(/Not allowed/);
    await db.query("update private.staff set role = 'admin'");
    expect((await staffRows("select * from public.admin_audit_log()")).length).toBeGreaterThan(0);
  });

  it("banning locks the account, blocks re-signup by email and ends their matches", async () => {
    const r = await staff<{ result: string }>("public.admin_ban_user($1, 'Harassment, verified')", [M.id]);
    expect(r.result).toBe("ok");
    const acc = await db.query<{ status: string }>("select status::text from private.accounts where user_id = $1", [M.id]);
    expect(acc.rows[0].status).toBe("banned");
    const hook = await as(db, "supabase_auth_admin", null, (tx) =>
      tx.query<{ r: { error?: unknown } }>("select public.hook_before_user_created($1::jsonb) as r", [JSON.stringify({ user: { email: "Kabir+new@riverside.test" } })]),
    );
    expect(hook.rows[0].r.error).toBeTruthy();
    expect(await staff<{ result: string }>("public.admin_ban_user($1, 'nope')", [STAFF.id])).toEqual({ result: "is_staff" });
  });

  it("dismissing an intimate-image report lifts the hold", async () => {
    const ncii = (await rpc<{ report_id: string }>(X, "public.report_user($1, 'intimate_image', '')", [W.id]).catch(() => null))?.report_id;
    // Arjun has had no contact with Ananya beyond the deck, which counts.
    expect(ncii).toBeTruthy();
    await staff("public.admin_update_report($1, 'dismissed', 'Not an intimate image')", [ncii]);
    const hold = await db.query<{ safety_hold: boolean }>("select safety_hold from public.profiles where user_id = $1", [W.id]);
    expect(hold.rows[0].safety_hold).toBe(false);
  });

  it("users can't grant themselves staff roles or touch private tables", async () => {
    for (const sql of [
      `insert into private.staff (user_id, role) values ('${X.id}', 'admin')`,
      "select * from private.grievances",
      "select * from private.feedback",
      "select * from private.report_evidence",
      "update private.reports set status = 'dismissed'",
    ]) {
      expect(await errorOf(as(db, "authenticated", X.id, (tx) => tx.query(sql), { aal: "aal2" })), sql).toMatch(/permission denied/);
    }
  });
});

describe("export and deletion", () => {
  it("export contains my data and none of anyone else's", async () => {
    const e = await rpc<Record<string, unknown> & { account: { email: string }; messages_you_sent_still_stored: { text: string }[] }>(M, "public.my_data_export()");
    expect(e.account.email).toBe(M.email);
    expect(e.messages_you_sent_still_stored.map((m) => m.text)).toEqual(["send me pics or else"]);
    const text = JSON.stringify(e);
    expect(text).not.toContain(W.email);
    expect(text).not.toContain("hi Kabir");
    expect(text).not.toContain(W.id);
  });

  it("an age-locked person can delete their account but not sign up again with the same email", async () => {
    const TEEN: P = { id: "00000000-0000-4000-8000-0000000000f7", email: "teen@riverside.test", gender: "woman", showMe: ["man"] };
    await createAuthUser(db, TEEN.id, TEEN.email);
    expect(await rpc(TEEN, "public.complete_onboarding($1::date, true, true, 'v1')", [istDateOffset(16)])).toBe("under_18");
    expect(await rpc(TEEN, "public.prepare_account_deletion()")).toEqual({ result: "ok" });
    await db.query("delete from auth.users where id = $1", [TEEN.id]);
    const hook = await as(db, "supabase_auth_admin", null, (tx) =>
      tx.query<{ r: { error?: unknown } }>("select public.hook_before_user_created($1::jsonb) as r", [JSON.stringify({ user: { email: "Teen+again@riverside.test" } })]),
    );
    expect(hook.rows[0].r.error).toBeTruthy();
    // An ordinary deletion leaves the email free to join again.
    expect(await rpc(X, "public.prepare_account_deletion()")).toEqual({ result: "ok" });
    expect((await db.query("select reason from private.ban_hashes")).rows).toEqual([{ reason: "age_locked" }]);
  });

  it("complaint deadlines follow the 2026 IT Rules: 7 days general, 36 hours for content and reports", async () => {
    const { rows } = await db.query<{ category: string; resolve_hours: number }>(
      "select category, resolve_hours from private.deadlines where category in ('content', 'report', 'account', 'other', 'ncii') order by category",
    );
    expect(rows).toEqual([
      { category: "account", resolve_hours: 168 },
      { category: "content", resolve_hours: 36 },
      { category: "ncii", resolve_hours: 2 },
      { category: "other", resolve_hours: 168 },
      { category: "report", resolve_hours: 36 },
    ]);
  });

  it("deletion withdraws consent, queues files, ends calls, and the cascade removes the rest", async () => {
    await rpc(M, "public.start_call($1)", [match]);
    await rpc(W, "public.report_user($1, 'harassment', '')", [M.id]);
    expect(await rpc(M, "public.prepare_account_deletion()")).toEqual({ result: "ok" });
    const c = await db.query<{ withdrawn: boolean }>("select bool_and(withdrawn_at is not null) as withdrawn from public.consents where user_id = $1", [M.id]);
    expect(c.rows[0].withdrawn).toBe(true);
    const q = await db.query("select path from private.media_deletions where bucket = 'photos'");
    expect(q.rows).toHaveLength(1);
    const calls = await db.query<{ status: string }>("select status::text from public.calls");
    expect(calls.rows[0].status).toBe("ended");

    // Step 2, done by the server with the service role.
    await db.query("delete from auth.users where id = $1", [M.id]);
    for (const t of ["public.profiles", "public.photos", "public.messages", "public.swipes", "public.consents"]) {
      const { rows } = await db.query(`select 1 from ${t} where ${t === "public.messages" ? "sender" : t === "public.swipes" ? "swiper" : "user_id"} = $1`, [M.id]);
      expect(rows, t).toEqual([]);
    }
    expect((await db.query("select 1 from private.reports")).rows).toHaveLength(1);
    const audit = await db.query("select 1 from private.audit_log where action = 'account.deletion_requested'");
    expect(audit.rows).toHaveLength(1);
  });

  it("feedback is stored for staff only", async () => {
    expect(await rpc(W, "public.send_feedback('Add dark mode... oh wait')")).toBe("ok");
    expect(await rpc(W, "public.send_feedback('   ')")).toBe("bad_body");
    expect((await staffRows<{ body: string }>("select body from public.admin_feedback()")).map((f) => f.body)).toEqual(["Add dark mode... oh wait"]);
  });
});

describe("retention", () => {
  it("the sweep deletes closed cases and their evidence files after the retention date", async () => {
    const r = (await rpc<{ report_id: string }>(W, "public.report_user($1, 'harassment', '')", [M.id])).report_id;
    await as(db, "service_role", null, (tx) => tx.query("select public.add_evidence_file($1, $2)", [r, `${r}/photo-0.webp`]));
    await staff("public.admin_update_report($1, 'actioned', 'done')", [r]);
    await db.query("update private.reports set retain_until = now() - interval '1 second'");
    const due = await as(db, "service_role", null, (tx) => tx.query<{ bucket: string; path: string }>("select * from public.sweep_expired()"));
    expect(due.rows).toContainEqual({ bucket: "evidence", path: `${r}/photo-0.webp` });
    expect((await db.query("select 1 from private.reports")).rows).toEqual([]);
  });

  it("evidence files can only be recorded under their own report", async () => {
    const r = (await rpc<{ report_id: string }>(W, "public.report_user($1, 'harassment', '')", [M.id])).report_id;
    await as(db, "service_role", null, (tx) => tx.query("select public.add_evidence_file($1, 'someone-else/x.webp')", [r]));
    const { rows } = await db.query<{ files: string[] }>("select files from private.report_evidence");
    expect(rows[0].files).toEqual([]);
  });
});
