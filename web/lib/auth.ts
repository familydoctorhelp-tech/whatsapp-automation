import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type Role = "admin" | "staff" | "doctor";
export type Me = { userId: string; email: string; role: Role; fullName: string; doctorId: string | null };

/** The signed-in staff member, or null. Cached per request. */
export const getMe = cache(async (): Promise<Me | null> => {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: staff } = await sb.from("staff").select("role, full_name, doctor_id, active").eq("user_id", user.id).maybeSingle();
  if (!staff?.active) return null;
  return { userId: user.id, email: user.email ?? "", role: staff.role as Role, fullName: staff.full_name, doctorId: staff.doctor_id };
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
