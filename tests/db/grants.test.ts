import { beforeAll, describe, expect, it } from "vitest";
import { freshDb, type Db } from "./harness";

// A whole-database audit after every migration. If a later migration adds a
// table without RLS, exposes a function by accident or forgets search_path on a
// SECURITY DEFINER function, these tests fail.

let db: Db;
beforeAll(async () => {
  db = await freshDb();
});

// Every function a signed-in user may call. Adding one is a deliberate change
// to this list, reviewed with the function's own checks.
const AUTHENTICATED_ALLOWED = [
  "admin_audit_log", "admin_ban_user", "admin_feedback", "admin_grievance", "admin_log_order", "admin_queue",
  "admin_report", "admin_unlock_age", "admin_update_grievance", "admin_update_report",
  "answer_call", "block_user", "caller_room_ok", "complete_onboarding", "delete_my_photo", "end_call",
  "file_grievance", "game_state", "get_deck", "guess_lie", "in_live_match", "is_active_member", "my_account", "my_data_export",
  "my_grievances", "my_matches", "my_photo_count", "my_staff_role", "open_view_once", "play_this_or_that", "play_two_truths", "prepare_account_deletion",
  "reorder_my_photos", "report_user", "save_my_profile", "send_feedback", "send_message", "set_visibility",
  "start_call", "start_game", "swipe", "unmatch", "voice_path_for",
].sort();

// Functions only the server (service role) may call.
const SERVICE_ONLY = [
  "add_evidence_file", "call_room_finished", "expire_overdue_matches", "file_public_grievance", "grievance_status",
  "media_deleted", "open_signup_until", "rate_limit_hit", "register_photo", "register_voice_message", "signup_college", "sweep_expired",
  "voice_send_check",
];

describe("database-wide grant audit", () => {
  it("every table in public and private has row level security or no API access at all", async () => {
    const { rows } = await db.query<{ t: string }>(
      `select n.nspname || '.' || c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(rows).toEqual([]);
    const priv = await db.query<{ t: string }>(
      `select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'private' and c.relkind in ('r', 'S')
         and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'))`,
    );
    expect(priv.rows).toEqual([]);
  });

  it("anon can call no function in public or private", async () => {
    const { rows } = await db.query<{ f: string }>(
      `select n.nspname || '.' || p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute')`,
    );
    expect(rows).toEqual([]);
  });

  it("signed-in users can call exactly the reviewed list of functions", async () => {
    const { rows } = await db.query<{ f: string }>(
      `select distinct p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and has_function_privilege('authenticated', p.oid, 'execute')
       order by 1`,
    );
    expect(rows.map((r) => r.f)).toEqual(AUTHENTICATED_ALLOWED);
  });

  it("server-only functions are callable by the service role and nobody else", async () => {
    for (const f of SERVICE_ONLY) {
      const { rows } = await db.query<{ svc: boolean; authd: boolean }>(
        `select bool_or(has_function_privilege('service_role', p.oid, 'execute')) as svc,
                bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as authd
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`,
        [f],
      );
      expect(rows[0], f).toEqual({ svc: true, authd: false });
    }
  });

  // PostgREST runs STABLE/IMMUTABLE functions in a read-only transaction, so a
  // function that writes (even just a rate-limit row) must be VOLATILE.
  it("no STABLE or IMMUTABLE function writes anything", async () => {
    const { rows } = await db.query<{ f: string }>(
      `select n.nspname || '.' || p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and p.provolatile <> 'v'
         and p.prosrc ~* '(\\minsert\\s+into|\\mupdate\\s+(public|private)\\.|\\mdelete\\s+from|user_rate_limit|rate_limit_hit|private\\.audit\\()'`,
    );
    expect(rows).toEqual([]);
  });

  it("every SECURITY DEFINER function pins an empty search_path", async () => {
    const { rows } = await db.query<{ f: string }>(
      `select n.nspname || '.' || p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private') and p.prosecdef
         and not coalesce(p.proconfig, '{}') @> array['search_path=""']`,
    );
    expect(rows).toEqual([]);
  });

  it("every storage bucket is private", async () => {
    const { rows } = await db.query<{ id: string; public: boolean }>("select id, public from storage.buckets order by id");
    expect(rows).toEqual([
      { id: "evidence", public: false },
      { id: "photos", public: false },
      { id: "voice", public: false },
    ]);
  });

  it("the audit log can't be changed even by the database owner", async () => {
    await db.query("insert into private.audit_log (action) values ('test')");
    await expect(db.query("update private.audit_log set action = 'x'")).rejects.toThrow(/append-only/);
    await expect(db.query("delete from private.audit_log")).rejects.toThrow(/append-only/);
    await expect(db.query("truncate private.audit_log")).rejects.toThrow(/append-only/);
  });
});
