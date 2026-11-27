"use server";
import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { str } from "@/lib/util";

export type FormState = { error?: string; ok?: string } | undefined;

export async function signIn(_prev: FormState, fd: FormData): Promise<FormState> {
  const sb = await createClient();
  const { data, error } = await sb.auth.signInWithPassword({ email: str(fd, "email"), password: str(fd, "password") });
  if (error || !data.user) return { error: "Incorrect email or password." };
  const { data: staff } = await sb.from("staff").select("role, active").eq("user_id", data.user.id).maybeSingle();
  if (!staff?.active) {
    await sb.auth.signOut();
    return { error: "This account doesn't have access. Please contact the clinic admin." };
  }
  redirect(staff.role === "doctor" ? "/doctor" : "/admin");
}

export async function sendReset(_prev: FormState, fd: FormData): Promise<FormState> {
  const email = str(fd, "email");
  if (!email.includes("@")) return { error: "Please enter your email address." };
  const sb = await createClient();
  await sb.auth.resetPasswordForEmail(email, { redirectTo: `${env.siteUrl()}/auth/callback?next=/account/password` });
  // Same answer whether or not the account exists (don't reveal who has an account).
  return { ok: "If that email has an account, a reset link is on its way." };
}

export async function setPassword(_prev: FormState, fd: FormData): Promise<FormState> {
  const password = str(fd, "password");
  if (password.length < 10) return { error: "Use at least 10 characters." };
  if (password !== str(fd, "confirm")) return { error: "The two passwords don't match." };
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { error: "Your link has expired. Please request a new one." };
  const { error } = await sb.auth.updateUser({ password });
  if (error) return { error: error.message };
  const { data: staff } = await sb.from("staff").select("role").eq("user_id", user.id).maybeSingle();
  redirect(staff?.role === "doctor" ? "/doctor?ok=Password%20saved" : "/admin?ok=Password%20saved");
}
