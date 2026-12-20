/**
 * Reads the Supabase settings from environment variables in one place.
 *
 * The publishable key is designed to be public (it is sent to browsers in
 * every Supabase app): it only allows what Row Level Security allows.
 * If the variables are missing (e.g. a fresh clone without .env.local) the
 * price-comparison part of the site keeps working and the auth pages show a
 * "not configured" message instead of crashing.
 */
export function getSupabaseConfig(): { url: string; publishableKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

/** Public base URL of this site, used in links inside confirmation emails. */
export function getSiteUrl(): string {
  return (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}
