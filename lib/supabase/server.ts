/**
 * Supabase client for server code: Server Components, Server Actions and
 * Route Handlers. It reads the user's session from the request cookies and,
 * when Supabase refreshes the tokens, writes the new cookies back.
 *
 * Create a new client per request (never share one between users): the
 * client holds the session of whoever made the current request.
 */
import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabaseConfig } from "./config";

export async function createClient() {
  const config = getSupabaseConfig();
  if (!config) {
    throw new Error("Supabase is not configured. Copy .env.example to .env.local and fill it in.");
  }

  const cookieStore = await cookies();

  return createServerClient(config.url, config.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components are not allowed to set cookies. That is fine:
          // proxy.ts refreshes the session cookies on every request before
          // the page renders, so nothing is lost here.
        }
      },
    },
  });
}
