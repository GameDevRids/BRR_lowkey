import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");
const migrationsDir = join(root, "supabase", "migrations");

export type Db = PGlite;

/**
 * Fresh database: Supabase stub, every migration in order, then the fake seed.
 * `before` stops at that migration (e.g. "0010"), to test what it does to existing data.
 */
export async function freshDb(before?: string): Promise<Db> {
  const db = new PGlite();
  await db.exec(readFileSync(join(__dirname, "supabase-stub.sql"), "utf8"));
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    if (before && file >= before) break;
    await runMigration(db, file);
  }
  await db.exec(readFileSync(join(root, "supabase", "seed.sql"), "utf8"));
  return db;
}

/** Runs one migration file, e.g. "0010_open_messaging.sql". */
export async function runMigration(db: Db, file: string) {
  await db.exec(readFileSync(join(migrationsDir, file), "utf8"));
}

/** Creates an auth user the way Supabase Auth would (as the superuser). */
export async function createAuthUser(db: Db, id: string, email: string, appMetadata: Record<string, unknown> = {}) {
  await db.query("insert into auth.users (id, email, raw_app_meta_data) values ($1, $2, $3)", [id, email, JSON.stringify(appMetadata)]);
}

type Role = "anon" | "authenticated" | "service_role" | "supabase_auth_admin";

/**
 * Runs `fn` inside a transaction as a Data API role, with the JWT `sub` set
 * like PostgREST does. Always rolls back the role switch afterwards.
 */
export async function as<T>(
  db: Db,
  role: Role,
  userId: string | null,
  fn: (tx: Db) => Promise<T>,
  extraClaims: Record<string, unknown> = {},
): Promise<T> {
  await db.exec("begin");
  try {
    await db.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ ...(userId ? { sub: userId } : {}), role, aal: "aal1", ...extraClaims }),
    ]);
    await db.exec(`set local role ${role}`);
    const out = await fn(db);
    await db.exec("commit");
    return out;
  } catch (e) {
    await db.exec("rollback");
    throw e;
  }
}

/** Postgres array literal for a query parameter (PGlite doesn't serialise JS arrays for these). */
export function pgArray(items: string[]): string {
  return `{${items.map((s) => `"${s.replace(/["\\]/g, "\\$&")}"`).join(",")}}`;
}

/** Resolves with the Postgres error message, or fails if no error was thrown. */
export async function errorOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("expected the database to refuse this, but it was allowed");
}

/** ISO date `years` years and `days` days before today in India. */
export function istDateOffset(years: number, days = 0): string {
  const nowIst = new Date(Date.now() + 5.5 * 3600_000);
  const d = new Date(Date.UTC(nowIst.getUTCFullYear() - years, nowIst.getUTCMonth(), nowIst.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}
