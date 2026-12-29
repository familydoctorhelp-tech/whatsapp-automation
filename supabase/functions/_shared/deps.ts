// Builds real dependencies from Edge Function secrets (Deno only).
import { createClient } from "npm:@supabase/supabase-js@2";
import { GoogleMeet } from "./google.ts";
import { PhonePe, type PhonePeEnv } from "./phonepe.ts";
import { SupabaseRepo } from "./repo.ts";
import type { Deps } from "./types.ts";
import { WhatsAppClient } from "./whatsapp.ts";

export function env(name: string, fallback?: string): string {
  const v = Deno.env.get(name) ?? fallback;
  if (v === undefined || v === "") throw new Error(`Missing secret ${name}`);
  return v;
}
const optional = (name: string) => Deno.env.get(name) || "";

export function buildDeps(): Deps & { repo: SupabaseRepo; wa: WhatsAppClient; phonepe: PhonePe } {
  const now = () => new Date();
  // Supabase injects SUPABASE_SERVICE_ROLE_KEY; projects using only the new "secret" API keys can set
  // SERVICE_ROLE_KEY themselves (custom secrets may not start with SUPABASE_).
  const serviceKey = Deno.env.get("SERVICE_ROLE_KEY") || env("SUPABASE_SERVICE_ROLE_KEY");
  const sb = createClient(env("SUPABASE_URL"), serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const repo = new SupabaseRepo(sb, now);
  const wa = new WhatsAppClient(
    { token: env("WHATSAPP_TOKEN"), phoneNumberId: env("WHATSAPP_PHONE_NUMBER_ID"), graphVersion: env("WHATSAPP_GRAPH_VERSION", "v23.0") },
    (e) => repo.logOutbound(e).catch(() => undefined),
  );
  const phonepe = new PhonePe({
    env: (Deno.env.get("PHONEPE_ENV") === "production" ? "production" : "sandbox") as PhonePeEnv,
    clientId: optional("PHONEPE_CLIENT_ID"),
    clientSecret: optional("PHONEPE_CLIENT_SECRET"),
    clientVersion: optional("PHONEPE_CLIENT_VERSION") || "1",
    webhookUsername: optional("PHONEPE_WEBHOOK_USERNAME"),
    webhookPassword: optional("PHONEPE_WEBHOOK_PASSWORD"),
  });
  const googleReady = optional("GOOGLE_CLIENT_ID") && optional("GOOGLE_CLIENT_SECRET") && optional("GOOGLE_REFRESH_TOKEN");
  const meet = googleReady
    ? new GoogleMeet({
      clientId: env("GOOGLE_CLIENT_ID"), clientSecret: env("GOOGLE_CLIENT_SECRET"), refreshToken: env("GOOGLE_REFRESH_TOKEN"),
      calendarId: env("GOOGLE_CALENDAR_ID", "primary"), timezone: "Asia/Kolkata",
    })
    : null;
  return {
    repo, wa, phonepe, pay: phonepe, media: wa, meet,
    siteUrl: env("PUBLIC_SITE_URL").replace(/\/+$/, ""),
    now,
    newId: () => crypto.randomUUID(),
    log: (msg, extra) => console.log(JSON.stringify({ msg, extra })),
  };
}

/** Run work after the HTTP response is sent (Supabase EdgeRuntime), falling back to awaiting it. */
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;
export async function background(p: Promise<unknown>): Promise<void> {
  const guarded = p.catch((e) => console.error(JSON.stringify({ msg: "background task failed", error: String(e?.stack ?? e) })));
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(guarded);
  else await guarded;
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
