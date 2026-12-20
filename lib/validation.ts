/**
 * zod schemas for everything that comes from the user: URL query strings
 * and dynamic route params. Pages use `safeParse` so bad input shows a
 * friendly message instead of crashing; lib/cheapshark.ts uses `parse` as a
 * second line of defence before anything is sent to the external API.
 */
import { z } from "zod";

/** Search text from `/search?q=...`. Trimmed, 1–100 characters. */
export const searchQuerySchema = z
  .string()
  .trim()
  .min(1, "Type a game title to search.")
  .max(100, "Search text can be at most 100 characters.");

/** CheapShark game ids are positive integers, e.g. "612" in `/game/612`. */
export const gameIdSchema = z
  .string()
  .regex(/^[1-9]\d{0,9}$/, "Game id must be a positive whole number.");

/** CheapShark store ids are small positive integers, e.g. "1" (Steam). Same rule as the database. */
export const storeIdSchema = z.string().regex(/^\d{1,4}$/, "Store id must be a number.");

/**
 * CheapShark deal ids are URL-encoded base64, e.g. "0f%2B4gT2...%3D". Only
 * letters, digits, % - _ are allowed, because the id is put into a store link.
 */
export const dealIdSchema = z.string().regex(/^[A-Za-z0-9%_-]{1,200}$/, "Invalid deal id.");

/** How many top deals to request (CheapShark allows up to 60 per page). */
export const pageSizeSchema = z.number().int().min(1).max(60);

/* ------------------------------------------------------------------ */
/* Authentication forms                                                */
/* ------------------------------------------------------------------ */

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "Email address is too long.")
  .pipe(z.email("Enter a valid email address."));

// 8+ characters (NIST guidance prefers length over complexity rules).
// 72 is the bcrypt limit used by Supabase Auth: longer input is cut off.
const newPasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(72, "Password can be at most 72 characters.");

export const signUpSchema = z.object({
  email: emailSchema,
  password: newPasswordSchema,
  displayName: z
    .string()
    .trim()
    .max(50, "Display name can be at most 50 characters.")
    .optional()
    .transform((name) => (name ? name : undefined)),
});

export const logInSchema = z.object({
  email: emailSchema,
  // No length rules on login: just pass it to Supabase, which checks it.
  password: z.string().min(1, "Enter your password.").max(72, "Password is too long."),
});

/* ------------------------------------------------------------------ */
/* Wishlist                                                            */
/* ------------------------------------------------------------------ */

/** Must match the trigger in supabase/migrations/…_create_wishlist_items.sql. */
export const WISHLIST_LIMIT = 50;

/** Must match the check in supabase/migrations/…_narrow_privileges.sql (audit L2). */
export const THUMB_MAX_LENGTH = 500;

/**
 * Target price typed by the user. Empty means "no target".
 * Accepts "12.5", "12.50" and the European "12,50"; at most 2 decimals and
 * below 1,000,000 (the database column is numeric(8,2)).
 */
export const targetPriceSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(",", "."))
  .refine((value) => value === "" || /^\d{1,6}(\.\d{1,2})?$/.test(value), {
    message: "Enter a price like 9.99, or leave it empty.",
  })
  .transform((value) => (value === "" ? null : Number(value)));

/**
 * Where to send the user after logging in (`?next=/wishlist`).
 * Only the pages a login can lead back to are allowed (audit M1): /account,
 * /wishlist and /game/<valid id>. Everything else falls back to /account:
 * - other sites ("https://evil.com", "//evil.com"): an attacker could craft a
 *   login link that redirects to their site afterwards (an "open redirect");
 * - /login, /signup: the user would land on a form again (a loop);
 * - /auth/confirm and API routes: callbacks, not pages to return to.
 */
export function safeNextPath(value: string | null | undefined, fallback = "/account"): string {
  const result = z.string().max(200).refine(isReturnPage).safeParse(value);
  return result.success ? result.data : fallback;
}

function isReturnPage(path: string): boolean {
  if (path === "/account" || path === "/wishlist") return true;
  const game = /^\/game\/([^/?#]+)$/.exec(path);
  return game !== null && gameIdSchema.safeParse(game[1]).success;
}

/**
 * A query-string value can be missing, a single string, or an array
 * (`?q=a&q=b`). We only ever use the first value.
 */
export function firstValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}
