import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type Role = "admin" | "staff" | "doctor";
export type Me = { userId: string; email: string; role: Role; fullName: string; doctorId: string | null };

/**
 * The signed-in staff member, or null. Cached per request.
 * getClaims() verifies the session token's signature locally (no Auth server round trip). The staff
 * lookup is the live check: deactivating a login (or deleting the user) takes effect immediately.
 */
export const getMe = cache(async (): Promise<Me | null> => {
  const sb = await createClient();
  const { data } = await sb.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return null;
  const { data: staff } = await sb.from("staff").select("role, full_name, doctor_id, active").eq("user_id", userId).maybeSingle();
  if (!staff?.active) return null;
  return { userId, email: data.claims.email ?? "", role: staff.role as Role, fullName: staff.full_name, doctorId: staff.doctor_id };
});

export function homeFor(role: Role) {
  return role === "doctor" ? "/doctor" : "/admin";
}

/** Guard for layouts, pages and server actions. */
export async function requireRole(...roles: Role[]): Promise<Me> {
  const me = await getMe();
  if (!me) redirect("/login");
  if (!roles.includes(me.role)) redirect(homeFor(me.role));
  return me;
}

export async function requireDoctor(): Promise<Me & { doctorId: string }> {
  const me = await requireRole("doctor");
  if (!me.doctorId) redirect("/login");
  return me as Me & { doctorId: string };
}
