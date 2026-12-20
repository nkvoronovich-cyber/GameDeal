/**
 * /wishlist (protected): the user's games, today's best price for each,
 * an editable target price, and a "Target reached" badge when the best price
 * is at or below the target (rule in lib/dealLogic.ts).
 *
 * Data comes from two places:
 * - Supabase `wishlist_items`, queried AS THE USER: Row Level Security makes
 *   Postgres return only rows where user_id = auth.uid(). The extra
 *   `.eq("user_id", ...)` is not needed for security but uses the index.
 * - CheapShark current prices for all items, fetched in batches of 25 ids
 *   (lib/cheapshark.ts getGamesByIds) and cached for 10 minutes.
 * If CheapShark fails, the list still shows; only the prices say "unavailable".
 * Each batch of 25 succeeds or fails on its own, so one failed request costs
 * only its own prices, and a failed store list only the store names (audit M5).
 * A game whose price is missing or invalid also says "unavailable": an unknown
 * price is never treated as $0, so it can never "reach" a target (audit H1).
 */
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import ListSkeleton from "@/components/ListSkeleton";
import StateMessage from "@/components/StateMessage";
import RemoveButton from "@/components/wishlist/RemoveButton";
import TargetPriceForm from "@/components/wishlist/TargetPriceForm";
import { AUTH_UNAVAILABLE_MESSAGE, requireUser } from "@/lib/auth";
import { getGamesByIds, getStoreIndexOrEmpty, storeNameOf, type GameDetails, type GamesLookup, type Store } from "@/lib/cheapshark";
import { isTargetReached } from "@/lib/dealLogic";
import { formatPrice } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { WISHLIST_LIMIT } from "@/lib/validation";

export async function generateMetadata(): Promise<Metadata> {
  return { title: "Your wishlist", robots: { index: false, follow: false } };
}

export default function WishlistPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display font-semibold">Your wishlist</h1>
      <Suspense fallback={<ListSkeleton rows={3} label="Loading your wishlist…" />}>
        <WishlistItems />
      </Suspense>
    </div>
  );
}

type Item = { id: string; game_id: string; title: string; thumb: string | null; target_price: number | null };

async function WishlistItems() {
  const auth = await requireUser("/wishlist");
  if (auth.status === "unavailable") return <StateMessage kind="error" title={AUTH_UNAVAILABLE_MESSAGE} />;
  const user = auth.user;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("wishlist_items")
    .select("id, game_id, title, thumb, target_price")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("Could not load wishlist", error.message);
    return (
      <StateMessage kind="error" title="Could not load your wishlist.">
        Please reload the page in a minute.
      </StateMessage>
    );
  }

  // numeric columns arrive as numbers or strings depending on size; normalise.
  const items: Item[] = data.map((row) => ({
    ...row,
    target_price: row.target_price === null ? null : Number(row.target_price),
  }));

  if (items.length === 0) {
    return (
      <StateMessage kind="empty" title="Your wishlist is empty.">
        Open any game and press “Add to wishlist”.{" "}
        <Link href="/" className="link">
          Browse today&apos;s top deals
        </Link>
      </StateMessage>
    );
  }

  // Prices are "nice to have": a CheapShark failure must not hide the list.
  const ids = items.map((item) => item.game_id);
  const [lookup, stores] = await Promise.all([
    getGamesByIds(ids).catch((priceError): GamesLookup => {
      console.error("Could not load wishlist prices", priceError);
      return { games: {}, failedIds: ids };
    }),
    getStoreIndexOrEmpty(),
  ]);
  const prices = lookup.games;
  const failedCount = items.filter((item) => lookup.failedIds.includes(item.game_id)).length;

  const reachedCount = items.filter((item) => {
    const best = prices[item.game_id]?.offers[0];
    return best && item.target_price !== null && isTargetReached(best.price, item.target_price);
  }).length;

  return (
    <div className="flex flex-col gap-4">
      <p className="font-mono text-caption text-muted tabular-nums">
        {items.length} of {WISHLIST_LIMIT} games
        {reachedCount > 0 && ` · ${reachedCount} reached your target price`}
      </p>
      {failedCount > 0 && (
        <StateMessage
          kind="error"
          title={
            failedCount === items.length
              ? "Current prices are unavailable right now."
              : `${failedCount} of ${items.length} current prices could not be loaded.`
          }
        >
          Your wishlist is safe; prices will be back when the price service responds.
        </StateMessage>
      )}
      <ul className="flex flex-col gap-4">
        {items.map((item) => (
          <WishlistCard
            key={item.id}
            item={item}
            game={prices[item.game_id]}
            stores={stores}
          />
        ))}
      </ul>
    </div>
  );
}

function WishlistCard({
  item,
  game,
  stores,
}: {
  item: Item;
  game: GameDetails | undefined; // undefined: its batch failed or CheapShark had no usable record
  stores: Record<string, Store>;
}) {
  const best = game?.offers[0]; // only valid prices, cheapest first
  const reached = best !== undefined && item.target_price !== null && isTargetReached(best.price, item.target_price);

  return (
    <li
      className={`flex flex-col gap-4 border-l-4 bg-panel p-4 sm:flex-row sm:items-start ${
        reached ? "border-l-buy" : "border-l-line"
      }`}
    >
      <Link href={`/game/${item.game_id}`} className="flex min-w-0 flex-1 items-center gap-4 hover:text-signal">
        {item.thumb ? (
          <Image
            src={item.thumb}
            alt={`Cover of ${item.title}`}
            width={120}
            height={45}
            unoptimized
            className="h-11 w-28 shrink-0 border-2 border-line bg-raised object-cover"
          />
        ) : (
          <div className="h-11 w-28 shrink-0 border-2 border-line bg-raised" aria-hidden="true" />
        )}
        <div className="min-w-0">
          <p className="line-clamp-2 font-medium">{item.title}</p>
          <p className="font-mono text-caption text-muted tabular-nums">
            {best
              ? `Now ${formatPrice(best.price)} at ${storeNameOf(stores, best.storeID)}`
              : !game || game.skippedOffers > 0
                ? "Price unavailable" // we do not know the price
                : "Not on sale anywhere right now" /* only a confirmed empty offer list */}
          </p>
          {reached && (
            <p className="mt-2 inline-block bg-buy px-2 py-1 font-mono text-caption font-medium text-board">
              Target reached
            </p>
          )}
        </div>
      </Link>
      <div className="flex items-start justify-between gap-4 sm:justify-end">
        <TargetPriceForm gameId={item.game_id} title={item.title} targetPrice={item.target_price} />
        <RemoveButton gameId={item.game_id} title={item.title} />
      </div>
    </li>
  );
}
