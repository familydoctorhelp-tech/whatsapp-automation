// Clinic-local date/time helpers. The clinic runs on Asia/Kolkata (no DST).
import type { Lang } from "./util.ts";

export const CLINIC_TZ = "Asia/Kolkata";

/** YYYY-MM-DD of an instant, in the clinic's time zone. */
export function localDay(d: Date, tz = CLINIC_TZ): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Add whole days to a YYYY-MM-DD string. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

const locale = (lang: Lang) => (lang === "kn" ? "kn-IN" : "en-IN");

/** "Mon, 30 Nov" / "ಸೋಮ, 30 ನವೆಂ" for a YYYY-MM-DD day. */
export function fmtDay(day: string, lang: Lang): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat(locale(lang), { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

/** Date of an instant, clinic-local. */
export function fmtDate(iso: string | Date, lang: Lang, tz = CLINIC_TZ): string {
  return new Intl.DateTimeFormat(locale(lang), { timeZone: tz, weekday: "short", day: "numeric", month: "short" })
    .format(new Date(iso));
}

/** "10:30 am" clinic-local. */
export function fmtTime(iso: string | Date, lang: Lang, tz = CLINIC_TZ): string {
  return new Intl.DateTimeFormat(locale(lang), { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true })
    .format(new Date(iso));
}

export function fmtDateTime(iso: string | Date, lang: Lang, tz = CLINIC_TZ): string {
  return `${fmtDate(iso, lang, tz)}, ${fmtTime(iso, lang, tz)}`;
}

/** True while WhatsApp's 24-hour customer-service window is open (with a 10-minute safety margin). */
export function inServiceWindow(lastInboundAt: string | null | undefined, now: Date): boolean {
  if (!lastInboundAt) return false;
  return now.getTime() - new Date(lastInboundAt).getTime() < 24 * 3600_000 - 10 * 60_000;
}
