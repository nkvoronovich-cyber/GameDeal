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
 * Note: CheapShark responses are cached for up to 10 minutes, so an
 * observation can be up to 10 minutes older than its `captured_at` time.
 */
import "server-only";
import { createAdminClient } from "./supabase/admin";
import { parseMoney } from "./cheapsharkParse";
import { gameIdSchema, storeIdSchema } from "./validation";

type Observation = { gameId: string; bestPrice: number; storeId: string };

export async function recordPriceSnapshot({ gameId, bestPrice, storeId }: Observation): Promise<void> {
  // Second line of defence: never store something that is not a real price.
  if (parseMoney(bestPrice) === null || !storeIdSchema.safeParse(storeId).success || !gameIdSchema.safeParse(gameId).success) {
    console.error("Price snapshot skipped: invalid observation");
    return;
  }

  const admin = createAdminClient();
  if (!admin) return; // collection disabled (no SUPABASE_SECRET_KEY)

  const { error } = await admin.from("price_snapshots").upsert(
    {
      game_id: gameIdSchema.parse(gameId),
      best_price: bestPrice,
      store_id: storeId,
    },
    { onConflict: "game_id,captured_on", ignoreDuplicates: true },
  );

  if (error) console.error("Could not record price snapshot", error.message);
}
