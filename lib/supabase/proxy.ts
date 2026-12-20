/**
 * Session refresh + route protection, called from the root proxy.ts on
 * every page request (proxy.ts is the Next.js 16 name for "middleware").
 *
 * 1. Refresh: Supabase access tokens are short-lived JWTs (1 hour by default).
 *    `getClaims()` verifies the token and, if it has expired, uses the
 *    refresh token to get a new one; the new cookies are copied onto both the
 *    request (so the page sees them) and the response (so the browser stores
 *    them). This is what keeps users logged in across reloads and days.
 * 2. Protect: anonymous visitors asking for a protected page are redirected
 *    to /login?next=<page>. This is only a fast first check; every protected
 *    page verifies the user again on the server (lib/auth.ts).
 *
 * Cookie changes must survive BOTH outcomes (audit task L1): if the refresh
 * fails (for example the session was revoked), Supabase deletes the dead
 * session cookies, and the redirect to /login must carry those deletions too,
 * otherwise the browser keeps sending a broken session on every request.
 * Every response that changes a cookie is marked "private, no-store", so no
 * shared cache (CDN) can store one user's session and serve it to another.
 */
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isTemporaryAuthError } from "./authErrors";
import { getSupabaseConfig, SESSION_COOKIE_OPTIONS } from "./config";

/** Sent with every response that sets or deletes a session cookie. */
export const NO_STORE = "private, no-cache, no-store, must-revalidate, max-age=0";

/** Pages that require a logged-in user (prefix match). */
const PROTECTED_PREFIXES = ["/account", "/wishlist"];

function isProtected(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });
  // Remembered so the same cookies and headers can be copied onto a redirect.
  let cookieChanges: { name: string; value: string; options: object }[] = [];
  let cacheHeaders: Record<string, string> = {};

  const config = getSupabaseConfig();
  if (!config) return response; // auth not configured: let the page explain it

  const supabase = createServerClient(config.url, config.publishableKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        cookieChanges = [...cookieChanges, ...cookiesToSet];
        // Supabase passes "Cache-Control: private, no-store" when it writes a
        // new session, but not when it deletes one, so we always add it.
        cacheHeaders = { ...cacheHeaders, ...headers, "Cache-Control": NO_STORE };
        response = NextResponse.next({ request });
        applyChanges(response);
      },
    },
  });

  // Do not put code between createServerClient and getClaims(): the refresh
  // must happen before anything reads the session.
  const { data, error } = await supabase.auth.getClaims();
  const isLoggedIn = Boolean(data?.claims?.sub);
  // If Supabase could not be reached we do not know who this is. Let the page
  // decide: its requireUser() shows "try again" instead of a login redirect
  // that would end the visit for no reason (audit M1).
  const authUnavailable = isTemporaryAuthError(error);

  if (!isLoggedIn && !authUnavailable && isProtected(request.nextUrl.pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = `?next=${encodeURIComponent(request.nextUrl.pathname)}`;
    const redirect = NextResponse.redirect(loginUrl);
    applyChanges(redirect); // keep the cookie deletions on the redirect (see top of file)
    return redirect;
  }

  return response;

  /** Copy every cookie change and cache header collected so far onto `target`. */
  function applyChanges(target: NextResponse) {
    for (const { name, value, options } of cookieChanges) target.cookies.set(name, value, options);
    for (const [key, value] of Object.entries(cacheHeaders)) target.headers.set(key, value);
  }
}
