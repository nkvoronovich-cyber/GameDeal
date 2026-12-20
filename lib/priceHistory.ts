/**
 * Price history collection: stores what CheapShark really reported.
 *
 * Rules (also in DATABASE.md):
 * - Only real observations: called with the best price the game page has
 *   just received from CheapShark. Nothing is backfilled or estimated.
 * - At most one row per game per UTC day. The database enforces this with a
 *   unique constraint; we ask it to silently ignore duplicates, so the first
 *   observation of the day is kept.
 * - Only valid prices: the game page records only a real best offer, and this
 *   function checks again (finite, ≥ 0, at most 2 decimals, valid store id),
 *   so an unknown price can never be stored as $0 (audit task H1).
 * - Best effort: if Supabase is down or not configured, the game page still
 *   works; we only log the problem.
 *
 * - Dated by observation (audit task H2): `captured_at` is the moment
 *   CheapShark reported the price (`observedAt`), not the moment of this write,
 *   so a price fetched at 23:59 UTC and written at 00:01 counts for the earlier
 *   day. Observations older than 15 minutes, from the future or without a
 *   valid time are skipped (rules in lib/snapshotPolicy.ts).
 * - If two writes race for the same game and day, the database keeps the
 *   first and ignores the second (ON CONFLICT DO NOTHING): the winning row is
 *   never changed afterwards.
 */
import "server-only";
import { createAdminClient } from "./supabase/admin";
import { parseMoney } from "./cheapsharkParse";
import { checkObservation } from "./snapshotPolicy";
import { gameIdSchema, storeIdSchema } from "./validation";

type Observation = { gameId: string; bestPrice: number; storeId: string; observedAt: string };

export async function recordPriceSnapshot({ gameId, bestPrice, storeId, observedAt }: Observation): Promise<void> {
  // Second line of defence: never store something that is not a real price.
  if (parseMoney(bestPrice) === null || !storeIdSchema.safeParse(storeId).success || !gameIdSchema.safeParse(gameId).success) {
    console.error("Price snapshot skipped: invalid observation");
    return;
  }

  const timing = checkObservation(observedAt, new Date());
  if (!timing.ok) {
    console.error(`Price snapshot skipped: observation is ${timing.reason}`);
    return;
  }

  const admin = createAdminClient();
  if (!admin) return; // collection disabled (no SUPABASE_SECRET_KEY)

  const { error } = await admin.from("price_snapshots").upsert(
    {
      game_id: gameIdSchema.parse(gameId),
      best_price: bestPrice,
      store_id: storeId,
      captured_at: timing.capturedAt, // the database derives captured_on (UTC day) from this
    },
    { onConflict: "game_id,captured_on", ignoreDuplicates: true },
  );

  if (error) console.error("Could not record price snapshot", error.message);
}
