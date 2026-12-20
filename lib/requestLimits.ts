/**
 * The app's rate limits, applied at the start of the log-in and sign-up
 * actions and the three wishlist actions (DECISIONS.md, "Rate limiting").
 *
 * - auth: 10 log-in or sign-up attempts per minute per IP address. Enough
 *   for a person who mistypes a password; slows down password guessing.
 *   Supabase applies its own, separate limits on top.
 * - wishlist: 30 changes per minute per IP address, far above normal use.
 *
 * The client's IP comes from the `x-forwarded-for` header, which the hosting
 * platform (Vercel) sets. Without such a proxy a client could send a fake
 * one, so locally this is a demonstration of the mechanism, not a defence.
 * There is no API route that calls CheapShark (search and game pages are
 * server-rendered pages whose CheapShark results are cached), so there is
 * nothing to limit there.
 */
import "server-only";
import { headers } from "next/headers";
import { createRateLimiter } from "./rateLimit";

const limiters = {
  auth: createRateLimiter({ limit: 10, windowMs: 60_000 }),
  wishlist: createRateLimiter({ limit: 30, windowMs: 60_000 }),
};

export const RATE_LIMIT_MESSAGE = "Too many attempts in a short time. Please wait a minute and try again.";

/** Counts this request against `group`; false = over the limit, refuse it. */
export async function allowRequest(group: keyof typeof limiters): Promise<boolean> {
  const requestHeaders = await headers();
  const ip = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() || requestHeaders.get("x-real-ip") || "unknown";
  const result = limiters[group](ip);
  if (!result.allowed) console.warn(`Rate limit reached for ${group}`); // no IP in the log
  return result.allowed;
}
