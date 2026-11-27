import "server-only";
import { redirect } from "next/navigation";

/** Redirect back to a page with a one-line success or error message (shown by <Flash/>). */
export function back(path: string, msg: { ok?: string; err?: string }): never {
  const [base, query = ""] = path.split("?");
  const p = new URLSearchParams(query);
  p.delete("ok");
  p.delete("err");
  if (msg.ok) p.set("ok", msg.ok);
  if (msg.err) p.set("err", msg.err);
  redirect(`${base}?${p.toString()}`);
}

export function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export function num(fd: FormData, key: string): number | null {
  const v = str(fd, key);
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Throw on Supabase errors (turns them into a visible error instead of silently doing nothing). */
export function must<T>(res: { data: T; error: { message: string } | null }, what = "Database"): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export async function sp(searchParams: SearchParams) {
  const raw = await searchParams;
  return (k: string) => {
    const v = raw[k];
    return Array.isArray(v) ? v[0] ?? "" : v ?? "";
  };
}

/** Friendly message for known database errors raised by our SQL functions. */
export function dbMessage(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  if (m.includes("SLOT_UNAVAILABLE")) return "That time is no longer free. Please choose another slot.";
  if (m.includes("NOT_CONFIRMED")) return "Only confirmed appointments can be changed.";
  if (m.includes("FORBIDDEN")) return "You don't have permission to do that.";
  if (m.includes("duplicate key")) return "That already exists.";
  return m.replace(/^[A-Za-z ]+: /, "");
}
