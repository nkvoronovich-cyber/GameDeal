/**
 * Data Access Layer for authentication: the ONE place pages and actions ask
 * "who is the current user?". Keeping it in one file makes the security rule
 * easy to check: every protected page and every Server Action calls
 * `requireUser()` itself instead of trusting proxy.ts alone.
 *
 * getUser() vs getClaims():
 * - `getUser()` asks the Supabase Auth server, so it also notices a session
 *   that was revoked (e.g. logged out on another device). Used for protected
 *   pages and actions, where being correct matters most.
 * - `getClaims()` only verifies the token's signature locally. Faster, used
 *   for the header's "Log in / Account" links, which are only cosmetic.
 */
import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getSupabaseConfig } from "./supabase/config";
import { createClient } from "./supabase/server";

export type CurrentUser = { id: string; email: string };

/** Authoritative check. Returns null when nobody is logged in. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  // The answer depends on who is asking, so it must never be prerendered at
  // build time, even when Supabase is not configured.
  await connection();
  if (!getSupabaseConfig()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? "" };
}

/** Like getCurrentUser(), but sends anonymous visitors to the login page. */
export async function requireUser(returnTo: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  return user;
}

/** Cheap check for cosmetic UI (header links). Never use it to protect data. */
export async function getSessionEmail(): Promise<string | null> {
  await connection();
  if (!getSupabaseConfig()) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return typeof claims.email === "string" ? claims.email : "";
}
