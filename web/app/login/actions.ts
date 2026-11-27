"use server";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { str } from "@/lib/util";

/** `email` is echoed back so the form can keep it after a failed attempt (React resets forms after an action). */
export type FormState = { error?: string; ok?: string; email?: string } | undefined;

const UNREACHABLE = "Can't reach the server right now. Please try again in a moment.";

export async function signIn(_prev: FormState, fd: FormData): Promise<FormState> {
  const email = str(fd, "email");
  const sb = await createClient();
  const { data, error } = await sb.auth.signInWithPassword({ email, password: str(fd, "password") });
  if (error && isAuthRetryableFetchError(error)) return { error: UNREACHABLE, email };
  if (error || !data.user) return { error: "Incorrect email or password.", email };
  const { data: staff, error: staffErr } = await sb.from("staff").select("role, active").eq("user_id", data.user.id).maybeSingle();
  if (staffErr) {
    await sb.auth.signOut();
    return { error: UNREACHABLE, email };
  }
  if (!staff?.active) {
    await sb.auth.signOut();
    return { error: "This account doesn't have access. Please contact the clinic admin.", email };
  }
  redirect(staff.role === "doctor" ? "/doctor" : "/admin");
}

export async function sendReset(_prev: FormState, fd: FormData): Promise<FormState> {
  const email = str(fd, "email");
  if (!email.includes("@")) return { error: "Please enter your email address.", email };
  const sb = await createClient();
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${env.siteUrl()}/auth/callback?next=/account/password` });
  if (error && isAuthRetryableFetchError(error)) return { error: UNREACHABLE, email };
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
