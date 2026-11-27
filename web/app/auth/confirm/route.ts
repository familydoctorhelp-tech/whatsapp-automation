// Links in invite / password-reset emails land here (see README: Supabase email templates).
// e.g. /auth/confirm?token_hash=...&type=invite&next=/account/password
import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

const TYPES: EmailOtpType[] = ["invite", "recovery", "magiclink", "email", "signup", "email_change"];

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const next = url.searchParams.get("next") ?? "/account/password";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/account/password";

  if (tokenHash && type && TYPES.includes(type)) {
    const sb = await createClient();
    const { error } = await sb.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL(safeNext, url.origin));
  }
  return NextResponse.redirect(new URL("/login?err=That%20link%20is%20invalid%20or%20has%20expired", url.origin));
}
