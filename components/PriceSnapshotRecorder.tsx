/**
 * Records today's best price for a game (lib/priceHistory.ts) without
 * slowing the page down and without stopping it from being prerendered.
 *
 * - `connection()` makes this tiny component wait for a real visitor's
 *   request. Without it, Next.js would also run it while prerendering the
 *   page at build time, which is not a real observation (and Next.js flags
 *   the timestamp as an "unstable value").
 * - `after()` runs the database write once the response has been sent, so
 *   the visitor never waits for it.
 * It renders nothing. The game page places it inside <Suspense>.
 */
import { after, connection } from "next/server";
import { recordPriceSnapshot } from "@/lib/priceHistory";

type Props = { gameId: string; bestPrice: number; storeId: string; observedAt: string };

export default async function PriceSnapshotRecorder({ gameId, bestPrice, storeId, observedAt }: Props) {
  await connection();
  // observedAt travels with the price, so the later write keeps the real time (H2).
  after(() => recordPriceSnapshot({ gameId, bestPrice, storeId, observedAt }));
  return null;
}
