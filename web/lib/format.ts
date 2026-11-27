// Everything is shown in clinic time (Asia/Kolkata).
export const TZ = "Asia/Kolkata";

const dateF = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", year: "numeric" });
const shortDateF = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
const timeF = new Intl.DateTimeFormat("en-IN", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true });
const dayF = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export const fmt = {
  date: (iso: string | Date) => dateF.format(new Date(iso)),
  shortDate: (iso: string | Date) => shortDateF.format(new Date(iso)),
  time: (iso: string | Date) => timeF.format(new Date(iso)),
  dateTime: (iso: string | Date) => `${shortDateF.format(new Date(iso))}, ${timeF.format(new Date(iso))}`,
  inr: (n: number) => `₹${n.toLocaleString("en-IN")}`,
  phone: (waId: string) => (waId.startsWith("91") && waId.length === 12 ? `+91 ${waId.slice(2, 7)} ${waId.slice(7)}` : `+${waId}`),
};

/** YYYY-MM-DD in clinic time. */
export function localDay(d: Date = new Date()): string {
  return dayF.format(d);
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Start of a clinic-local day as an ISO instant (IST is UTC+05:30, no DST). */
export function dayStartIso(day: string): string {
  return new Date(`${day}T00:00:00+05:30`).toISOString();
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
