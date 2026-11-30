// Times and days in India time, so the server and browser renders match.
export const clock = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
export const dayOf = (iso: string | number) => ymd.format(new Date(iso));
export function dayLabel(iso: string, now = Date.now()) {
  const d = dayOf(iso);
  if (d === dayOf(now)) return "Today";
  if (d === dayOf(now - 86_400_000)) return "Yesterday";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }).format(new Date(iso));
}
/** Messages from one person, minutes apart on the same day, sit together as a group. */
const GROUP_MS = 5 * 60_000;
export const sameGroup = (a: { sender: string; createdAt: string } | undefined, b: { sender: string; createdAt: string } | undefined) =>
  !!a && !!b && a.sender === b.sender && dayOf(a.createdAt) === dayOf(b.createdAt) && Date.parse(b.createdAt) - Date.parse(a.createdAt) < GROUP_MS;
