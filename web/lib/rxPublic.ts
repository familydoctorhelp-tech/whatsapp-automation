import "server-only";
import { rxQuery, type RxRow } from "@/lib/rx";
import { adminClient } from "@/lib/supabase/admin";

/**
 * Look up a prescription by its share-link token (patients have no login).
 * Uses the service role, so it only ever returns the single prescription the token belongs to.
 */
export async function rxByToken(token: string): Promise<RxRow | null> {
  if (!/^[A-Za-z0-9_-]{24,64}$/.test(token)) return null;
  const [rx] = await rxQuery(adminClient(), { column: "access_token", value: token });
  if (!rx || !rx.token_expires_at || new Date(rx.token_expires_at) < new Date()) return null;
  return rx;
}
