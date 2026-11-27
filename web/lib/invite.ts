import "server-only";
import type { Role } from "@/lib/auth";
import { env } from "@/lib/env";
import { adminClient } from "@/lib/supabase/admin";

/**
 * Create (or re-link) a dashboard login and email an invite. Caller must already be an admin.
 * The invite email links to /auth/confirm (see README: Supabase email templates).
 * Returns an error message, or null on success.
 */
export async function inviteLogin(email: string, fullName: string, role: Role, doctorId: string | null): Promise<string | null> {
  const admin = adminClient();
  const clean = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) return "Enter a valid email address.";

  let userId: string | null = null;
  const { data, error } = await admin.auth.admin.inviteUserByEmail(clean, {
    data: { full_name: fullName },
    redirectTo: `${env.siteUrl()}/account/password`,
  });
  if (data?.user) userId = data.user.id;
  else if (error && /already|registered|exists/i.test(error.message)) {
    // Existing account (e.g. re-adding someone): find it and link it.
    for (let page = 1; page <= 10 && !userId; page++) {
      const { data: list } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      userId = list?.users.find((u) => u.email?.toLowerCase() === clean)?.id ?? null;
      if (!list || list.users.length < 200) break;
    }
    if (!userId) return error.message;
  } else if (error) return error.message;

  const { error: staffErr } = await admin.from("staff").upsert(
    { user_id: userId, role, full_name: fullName, email: clean, doctor_id: doctorId, active: true },
    { onConflict: "user_id" },
  );
  return staffErr ? staffErr.message : null;
}

export async function sendPasswordReset(email: string): Promise<string | null> {
  const { error } = await adminClient().auth.resetPasswordForEmail(email, { redirectTo: `${env.siteUrl()}/account/password` });
  return error ? error.message : null;
}
