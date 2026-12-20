/**
 * A fixed-window rate limiter: at most `limit` attempts per key in each
 * window of `windowMs` milliseconds. Used to slow down password guessing,
 * sign-up spam and wishlist floods (see lib/requestLimits.ts).
 *
 * How it works: the first attempt for a key starts a window and a counter;
 * every attempt adds one; once the window is over, the next attempt starts a
 * new one. Simple to explain and to test, at the price of allowing a burst
 * at a window boundary (up to 2 × limit in a short moment).
 *
 * The counters live in this server process's memory. On a serverless host
 * (Vercel) each running instance has its own counters and loses them on a
 * restart, so this is a speed bump, not a hard guarantee (DECISIONS.md).
 *
 * No Next.js imports, so it is unit-tested directly (tests/rateLimit.test.ts).
 */

export type RateLimitResult = { allowed: boolean; retryAfterMs: number };

type Window = { start: number; count: number };

/** Keys kept before expired windows are cleaned up (bounds memory use). */
const MAX_KEYS = 10_000;

export function createRateLimiter({ limit, windowMs, now = Date.now }: { limit: number; windowMs: number; now?: () => number }) {
  const windows = new Map<string, Window>();

  return function hit(key: string): RateLimitResult {
    const time = now();
    let window = windows.get(key);
    if (!window || time - window.start >= windowMs) {
      window = { start: time, count: 0 };
      windows.set(key, window);
    }
    window.count++;

    if (windows.size > MAX_KEYS) {
      for (const [otherKey, other] of windows) {
        if (time - other.start >= windowMs) windows.delete(otherKey);
      }
    }

    return window.count <= limit
      ? { allowed: true, retryAfterMs: 0 }
      : { allowed: false, retryAfterMs: window.start + windowMs - time };
  };
}
