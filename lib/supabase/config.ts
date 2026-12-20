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

/**
 * Options for the Supabase session cookies (passed to createServerClient in
 * server.ts and proxy.ts). The library's defaults are SameSite=Lax,
 * HttpOnly off (so a browser Supabase client could read the session) and no
 * Secure flag. This app never uses Supabase in the browser, so:
 * - httpOnly: page scripts cannot read the session, an XSS bug cannot steal it;
 * - secure: only sent over HTTPS, when the site is served over HTTPS
 *   (SITE_URL), so a local `npm start` on http:// keeps working;
 * - sameSite "lax": not sent with cross-site form posts (CSRF), still sent
 *   when following a link to the site, e.g. the confirmation email.
 */
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: (process.env.SITE_URL ?? "").startsWith("https://"),
  sameSite: "lax",
  path: "/",
} as const;

/** Public base URL of this site, used in links inside confirmation emails. */
export function getSiteUrl(): string {
  return (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}
