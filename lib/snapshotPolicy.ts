/**
 * When may a price observation be stored, and under which date? (Audit task H2.)
 *
 * A snapshot must be dated by the moment CheapShark REPORTED the price
 * (`observedAt`, stamped in lib/cheapshark.ts when a fresh response arrives),
 * not by the moment the database write happens. The write runs later (after
 * the page is sent) and the data may come from the cache, so the two can be
 * minutes apart and even on different UTC days:
 *
 *   fetched 23:59 UTC, written 00:01 UTC  →  belongs to the EARLIER day
 *
 * The database derives `captured_on` (the UTC day) from `captured_at`, and
 * allows one row per game per day, so storing `captured_at = observedAt` is
 * enough to put every observation on the right day.
 *
 * Age limit (separate from the cache settings): the cache serves data that
 * is up to 10 minutes old, and up to 1 hour old while it refreshes in the
 * background. We only store observations at most 15 minutes old, so a stale
 * answer (or one kept because a refresh failed) is shown but not recorded;
 * the next fresh answer is. Pure functions: tested in tests/snapshotPolicy.test.ts.
 */

/** Oldest observation we still store: cache freshness (10 min) plus slack. */
export const MAX_OBSERVATION_AGE_MS = 15 * 60 * 1000;
/** Tolerated clock difference before a timestamp counts as "in the future". */
export const MAX_CLOCK_SKEW_MS = 60 * 1000;

export type ObservationCheck =
  | { ok: true; capturedAt: string; day: string }
  | { ok: false; reason: "invalid" | "future" | "too-old" };

/** Strict ISO 8601 UTC timestamp, as produced by Date.prototype.toISOString(). */
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * Decide whether an observation made at `observedAt` may be stored `now`.
 * On success returns the timestamp to store and the UTC day it belongs to.
 */
export function checkObservation(observedAt: unknown, now: Date): ObservationCheck {
  if (typeof observedAt !== "string" || !ISO_UTC.test(observedAt)) return { ok: false, reason: "invalid" };
  const observed = new Date(observedAt);
  // Rejects impossible dates like 2026-02-30 (they parse to a different string).
  if (Number.isNaN(observed.getTime()) || observed.toISOString() !== observedAt) return { ok: false, reason: "invalid" };

  const age = now.getTime() - observed.getTime();
  if (age < -MAX_CLOCK_SKEW_MS) return { ok: false, reason: "future" };
  if (age > MAX_OBSERVATION_AGE_MS) return { ok: false, reason: "too-old" };
  return { ok: true, capturedAt: observedAt, day: observedAt.slice(0, 10) };
}
