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
 */
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "./config";

/** Pages that require a logged-in user (prefix match). */
const PROTECTED_PREFIXES = ["/account", "/wishlist"];

function isProtected(pathname: string): boolean {
  return PROTECTED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });

  const config = getSupabaseConfig();
  if (!config) return response; // auth not configured: let the page explain it

  const supabase = createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        // Supabase adds "Cache-Control: private, no-store" here so a CDN never
        // caches a response that carries someone's session cookie.
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  // Do not put code between createServerClient and getClaims(): the refresh
  // must happen before anything reads the session.
  const { data } = await supabase.auth.getClaims();
  const isLoggedIn = Boolean(data?.claims?.sub);

  if (!isLoggedIn && isProtected(request.nextUrl.pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = `?next=${encodeURIComponent(request.nextUrl.pathname)}`;
    return NextResponse.redirect(loginUrl);
  }

  return response;
}
