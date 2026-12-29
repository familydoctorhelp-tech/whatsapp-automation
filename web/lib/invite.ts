import "server-only";
import type { Role } from "@/lib/auth";
import { env } from "@/lib/env";
import { adminClient } from "@/lib/supabase/admin";

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function confirmUrl(hashedToken: string, type: "invite" | "recovery"): string {
  const qs = new URLSearchParams({ token_hash: hashedToken, type, next: "/account/password" });
  return `${env.siteUrl()}/auth/confirm?${qs.toString()}`;
}

async function sendResendEmail(to: string, subject: string, html: string, text: string): Promise<string | null> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.resendApiKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.resendFromEmail(),
      to: [to],
      subject,
      html,
      text,
    }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { message?: string };
    return `Resend ${res.status}: ${body.message ?? "could not send email"}`;
  }
  return null;
}

/**
 * Create (or re-link) a dashboard login without using Supabase's built-in email sender,
 * then email the onboarding link through Resend.
 */
export async function inviteLogin(email: string, fullName: string, role: Role, doctorId: string | null): Promise<string | null> {
  const admin = adminClient();
  const clean = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) return "Enter a valid email address.";

  let userId: string | null = null;
  let linkType: "invite" | "recovery" = "invite";
  let hashedToken: string | null = null;

  const { data, error } = await admin.auth.admin.generateLink({
    type: "invite",
    email: clean,
    options: { data: { full_name: fullName }, redirectTo: `${env.siteUrl()}/account/password` },
  });

  if (data?.user && data.properties?.hashed_token) {
    userId = data.user.id;
    hashedToken = data.properties.hashed_token;
  } else if (error && /already|registered|exists/i.test(error.message)) {
    // Existing account (e.g. re-inviting someone): find the user and send a fresh recovery link via Resend.
    for (let page = 1; page <= 10 && !userId; page++) {
      const { data: list } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      userId = list?.users.find((u) => u.email?.toLowerCase() === clean)?.id ?? null;
      if (!list || list.users.length < 200) break;
    }
    if (!userId) return error.message;
    const rec = await admin.auth.admin.generateLink({
      type: "recovery",
      email: clean,
      options: { redirectTo: `${env.siteUrl()}/account/password` },
    });
    if (rec.error || !rec.data?.properties?.hashed_token) return rec.error?.message ?? "Could not generate login link.";
    linkType = "recovery";
    hashedToken = rec.data.properties.hashed_token;
  } else {
    return error?.message ?? "Could not generate invite link.";
  }

  const { error: staffErr } = await admin.from("staff").upsert(
    { user_id: userId, role, full_name: fullName, email: clean, doctor_id: doctorId, active: true },
    { onConflict: "user_id" },
  );
  if (staffErr) return staffErr.message;

  const url = confirmUrl(hashedToken, linkType);
  const roleLabel = role === "doctor" ? "Doctor Panel" : role === "admin" ? "Admin Panel" : "Front Desk Panel";
  const subject = `You're invited to Dr. Trimurthy Family Doctor (${roleLabel})`;
  const text = `Hello ${fullName},\n\nYour ${roleLabel} account is ready. Open this link to set your password and sign in:\n${url}\n\nIf you weren't expecting this email, you can ignore it.`;
  const html = `
    <p>Hello ${escapeHtml(fullName)},</p>
    <p>Your <strong>${escapeHtml(roleLabel)}</strong> account for <strong>Dr. Trimurthy Family Doctor</strong> is ready.</p>
    <p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;background:#0f766e;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">Set password &amp; sign in</a></p>
    <p style="color:#666;font-size:13px;">Or copy this link into your browser:<br>${escapeHtml(url)}</p>
    <p style="color:#666;font-size:12px;">If you weren't expecting this email, you can ignore it.</p>
  `;
  return sendResendEmail(clean, subject, html, text);
}

/** Generate a Supabase recovery link and deliver it through Resend instead of Supabase SMTP. */
export async function sendPasswordReset(email: string): Promise<string | null> {
  const clean = email.trim().toLowerCase();
  const { data, error } = await adminClient().auth.admin.generateLink({
    type: "recovery",
    email: clean,
    options: { redirectTo: `${env.siteUrl()}/account/password` },
  });
  if (error || !data?.properties?.hashed_token) return error?.message ?? "Could not generate reset link.";

  const url = confirmUrl(data.properties.hashed_token, "recovery");
  const subject = "Reset your Dr. Trimurthy Family Doctor password";
  const text = `Open this link to reset your password:\n${url}\n\nIf you didn't request this, you can ignore this email.`;
  const html = `
    <p>Open the link below to reset your password for <strong>Dr. Trimurthy Family Doctor</strong>:</p>
    <p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 18px;background:#0f766e;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;">Reset password</a></p>
    <p style="color:#666;font-size:13px;">Or copy this link into your browser:<br>${escapeHtml(url)}</p>
    <p style="color:#666;font-size:12px;">If you didn't request this, you can ignore this email.</p>
  `;
  return sendResendEmail(clean, subject, html, text);
}
