import "server-only";
import { env } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

type Notify =
  | { kind: "prescription_ready"; prescription_id: string }
  | { kind: "request_reply"; request_id: string; body: string }
  | { kind: "appointment_cancelled"; appointment_id: string; reason?: string }
  | { kind: "appointment_rescheduled"; appointment_id: string }
  | { kind: "meet_retry"; appointment_id: string };

/**
 * Ask the `notify` Edge Function to send a WhatsApp message (and update Google Calendar where needed).
 * The WhatsApp and Google credentials live only in Supabase; this passes the signed-in user's token,
 * which the function verifies against public.staff. Returns an error message, or null on success.
 */
export async function notify(body: Notify): Promise<string | null> {
  const sb = await createClient();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return "Not signed in";
  try {
    const res = await fetch(`${env.supabaseUrl()}/functions/v1/notify`, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}`, apikey: env.supabaseAnonKey(), "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (res.ok) return null;
    const j = await res.json().catch(() => ({}));
    return (j as { error?: string }).error ?? `notify failed (${res.status})`;
  } catch (e) {
    return (e as Error).message;
  }
}
