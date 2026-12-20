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
import { getSupabaseConfig, SESSION_COOKIE_OPTIONS } from "./config";

export async function createClient() {
  const config = getSupabaseConfig();
  if (!config) {
    throw new Error("Supabase is not configured. Copy .env.example to .env.local and fill it in.");
  }

  const cookieStore = await cookies();

  return createServerClient(config.url, config.publishableKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch (error) {
          // Server Components are not allowed to set cookies; Next.js then
          // throws "Cookies can only be modified in a Server Action or Route
          // Handler". That case is expected and harmless: proxy.ts already
          // refreshed the session cookies before the page started rendering.
          if (error instanceof Error && error.message.startsWith("Cookies can only be modified")) return;
          // Anything else is a real failure (audit L1). Log only the error
          // type, never cookie names or values, and fail the request so it
          // is not silently treated as success.
          console.error("Could not save the session cookies:", error instanceof Error ? error.name : typeof error);
          throw new Error("Could not save your login session. Please try again.");
        }
      },
    },
  });
}
