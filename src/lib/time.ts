// Dates are always shown in India time, so the server render and the browser
// render match (and staff in any time zone see the same deadline).
const fmt = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

export const istDateTime = (iso: string | Date) => `${fmt.format(new Date(iso))} IST`;
