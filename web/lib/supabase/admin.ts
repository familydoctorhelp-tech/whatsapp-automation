import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

/**
 * Service-role client: bypasses Row Level Security. Use ONLY after checking the caller's permission,
 * and only for things RLS can't express (inviting users, signed file URLs, public prescription links).
 */
export function adminClient() {
  return createClient(env.supabaseUrl(), env.serviceRoleKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
