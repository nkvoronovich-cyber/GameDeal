/**
 * Tells two very different auth failures apart (audit task M1):
 *
 * - "Not logged in": no session cookie, or a session Supabase rejected
 *   (revoked, expired, deleted user). The right answer is the login page.
 * - "Supabase is temporarily unreachable": network error, 5xx, rate limit.
 *   We do NOT know who the visitor is. Sending them to /login would loop
 *   (the login page would see the cookie and send them back), and deleting
 *   the session would log out a user who did nothing wrong. The right answer
 *   is a "try again in a minute" message.
 *
 * Pure function on the error's name and HTTP status, so it is unit-tested
 * in tests/authErrors.test.ts and usable from proxy.ts and lib/auth.ts.
 */

/** Error classes supabase-js uses when it could not get an answer at all. */
const TEMPORARY_ERROR_NAMES = ["AuthRetryableFetchError", "AuthUnknownError", "AuthRefreshDiscardedError"];

export function isTemporaryAuthError(error: { name?: string; status?: number } | null | undefined): boolean {
  if (!error) return false;
  if (error.name && TEMPORARY_ERROR_NAMES.includes(error.name)) return true;
  const status = error.status ?? 0;
  return status === 429 || status >= 500; // rate limited, or a server-side failure
}
