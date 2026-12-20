/**
 * Data Access Layer for authentication: the ONE place pages and actions ask
 * "who is the current user?". Keeping it in one file makes the security rule
 * easy to check: every protected page and every Server Action calls
 * `requireUser()` itself instead of trusting proxy.ts or the header.
 *
 * getUser() vs getClaims():
 * - `getUser()` asks the Supabase Auth server, so it also notices a session
 *   that was revoked (e.g. logged out on another device). Used for protected
 *   pages, actions, and for deciding whether to skip the login and sign-up
 *   forms (audit M1), where being correct matters most.
 * - `getClaims()` only verifies the token's signature locally. Faster, used
 *   only for the header's "Log in / Account" links, which grant nothing.
 *
 * Three possible answers (audit M1), because "Supabase did not answer" is not
 * the same as "not logged in" (see lib/supabase/authErrors.ts):
 * - logged-in:   the server confirmed the session.
 * - logged-out:  no session, or the server rejected it.
 * - unavailable: the server could not be reached. We keep the session and
 *                show "try again", never a login redirect (that would loop).
 */
import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isTemporaryAuthError } from "./supabase/authErrors";
import { getSupabaseConfig } from "./supabase/config";
import { createClient } from "./supabase/server";

export type CurrentUser = { id: string; email: string };

export type AuthCheck =
  | { status: "logged-in"; user: CurrentUser }
  | { status: "logged-out" }
  | { status: "unavailable" };

/** Authoritative check with the Supabase Auth server. */
export async function checkUser(): Promise<AuthCheck> {
  // The answer depends on who is asking, so it must never be prerendered at
  // build time, even when Supabase is not configured.
  await connection();
  if (!getSupabaseConfig()) return { status: "logged-out" };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (!error && data.user) {
    return { status: "logged-in", user: { id: data.user.id, email: data.user.email ?? "" } };
  }
  if (isTemporaryAuthError(error)) {
    // Only the error type and status: never tokens, cookies or user data.
    console.error("Auth check: Supabase did not answer", error?.name, error?.status);
    return { status: "unavailable" };
  }
  return { status: "logged-out" };
}

/**
 * For protected pages and Server Actions. Logged-out visitors are sent to the
 * login page (with a way back); otherwise the caller gets the check result
 * and MUST handle "unavailable" itself (show or return a "try again" message).
 */
export async function requireUser(returnTo: string): Promise<Exclude<AuthCheck, { status: "logged-out" }>> {
  const auth = await checkUser();
  if (auth.status === "logged-out") redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  return auth;
}

/** Shown or returned when the Auth server did not answer. */
export const AUTH_UNAVAILABLE_MESSAGE =
  "We could not check your login because the login service is not responding. You are still logged in; please try again in a minute.";

/** Cheap check for cosmetic UI (header links). Never use it to protect data or to redirect. */
export async function getSessionEmail(): Promise<string | null> {
  await connection();
  if (!getSupabaseConfig()) return null;
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return typeof claims.email === "string" ? claims.email : "";
}
