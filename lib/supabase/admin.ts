/**
 * Supabase client with the SECRET key (database role `service_role`, which
 * bypasses Row Level Security). Used for exactly one job: writing real price
 * observations into `price_snapshots`, a table nobody else may write to.
 *
 * Safety:
 * - `import "server-only"` stops the build if a Client Component imports it.
 * - The key has no NEXT_PUBLIC_ prefix, so Next.js never sends it to browsers.
 * - No session is stored: this client acts as "the server", not as a user.
 * Returns null when the key is not configured (history collection is then
 * simply switched off; the rest of the site works normally).
 */
import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "./config";

export function createAdminClient() {
  const config = getSupabaseConfig();
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!config || !secretKey) return null;

  return createClient(config.url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
