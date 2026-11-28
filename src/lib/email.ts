// Mirrors private.normalize_email in the database. The database is the
// authority on which domains are allowed; this only tidies input and gives
// fast feedback.
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1 || at !== email.indexOf("@") || at === email.length - 1) return null;
  const local = email.slice(0, at).replace(/\+.*$/, "");
  const domain = email.slice(at + 1);
  if (!local || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) || domain.includes("..")) return null;
  if (email.length > 254) return null;
  return `${local}@${domain}`;
}
