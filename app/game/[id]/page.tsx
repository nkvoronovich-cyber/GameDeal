/**
 * /game/[id] : one game, every store offer sorted by price, the cheapest
 * price ever, and the Buy-or-Wait badge (rule in lib/dealLogic.ts).
 *
 * Server-rendered so search engines see the full content. The id is
 * validated with zod; unknown or malformed ids show the 404 page.
 * While this page loads, app/game/[id]/loading.tsx is shown, and if
 * CheapShark fails, app/game/[id]/error.tsx is shown.
 * Each view also records today's best price in `price_snapshots`
 * (lib/priceHistory.ts), the source of real price history.
 *
 * Design: a large banner with the game's Steam artwork when one exists
 * (otherwise the small cover), the verdict as a "status", a savings receipt
 * for the best offer, and the store offers as a departure board.
 */
import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import WishlistButton from "@/components/wishlist/WishlistButton";
import BuyOrWaitBadge from "@/components/BuyOrWaitBadge";
import PriceSnapshotRecorder from "@/components/PriceSnapshotRecorder";
import RarityLabel from "@/components/RarityLabel";
import SavingsReceipt from "@/components/SavingsReceipt";
import StateMessage from "@/components/StateMessage";
import {
  dealRedirectUrl,
  getDealRatings,
  getGameDetails,
  getStores,
  indexStores,
  storeLogoUrl,
} from "@/lib/cheapshark";
import { bestMatchedRating, discountPercent } from "@/lib/cheapsharkParse";
import { getBuyOrWait } from "@/lib/dealLogic";
import { formatDate, formatPrice } from "@/lib/format";
import { hasSteamHero, steamHeroUrl } from "@/lib/steamImages";
import { gameIdSchema } from "@/lib/validation";

/** Validate the id and load the game; `null` means "show 404". */
async function loadGame(rawId: string) {
  const parsed = gameIdSchema.safeParse(rawId);
  if (!parsed.success) return null;
  const game = await getGameDetails(parsed.data);
  return game ? { id: parsed.data, game } : null;
}

export async function generateMetadata({ params }: PageProps<"/game/[id]">): Promise<Metadata> {
  const { id } = await params;
  // getGameDetails is cached, so the page below reuses this same result.
  const loaded = await loadGame(id).catch(() => null);
  if (!loaded) return { title: "Game not found" };

  const { game } = loaded;
  const title = game.info.title;
  const best = game.offers[0];
  // Only state prices we actually know (an unknown price is never "Free").
  const low = game.lowestEver ? ` Lowest price ever ${formatPrice(game.lowestEver.price)}.` : "";
  const description = best
    ? `Compare ${game.offers.length} store prices for ${title}. Best price now ${formatPrice(best.price)}.${low}`
    : `Store prices for ${title}.${low}`;

  return {
    title: `${title}: price comparison`,
    description,
    alternates: { canonical: `/game/${loaded.id}` },
    openGraph: { title: `${title} deals`, description, images: [{ url: game.info.thumb, alt: title }] },
  };
}

export default async function GamePage({ params }: PageProps<"/game/[id]">) {
  const { id } = await params;
  const loaded = await loadGame(id);
  if (!loaded) notFound();

  const { game } = loaded;
  const steamAppId = game.info.steamAppID;
  const [stores, ratings, hasHero] = await Promise.all([
    getStores().then(indexStores),
    // Deal Rating is "nice to have": if this lookup fails we still show the page.
    getDealRatings(loaded.id, game.info.title).catch(() => ({}) as Record<string, number>),
    steamAppId ? hasSteamHero(steamAppId) : Promise.resolve(false),
  ]);
  const heroUrl = hasHero && steamAppId ? steamHeroUrl(steamAppId) : null;

  // Only offers with a valid price, cheapest first (lib/cheapsharkParse.ts).
  const offers = game.offers;
  const best = offers[0];
  const lowestEver = game.lowestEver; // null = unknown, never $0

  // Ratings belong to deal ids; ratings of deals no longer offered are ignored.
  const bestRating = bestMatchedRating(offers, ratings);
  const advice = best
    ? getBuyOrWait({
        currentBestPrice: best.price,
        cheapestPriceEver: lowestEver?.price ?? null,
        dealRating: bestRating,
      })
    : null;

  return (
    <article className="flex flex-col gap-12">
      <header className="flex flex-col gap-6">
        {heroUrl ? (
          // Wide Steam artwork with the title on top of a dark fade.
          <div className="relative -mx-4 h-56 sm:mx-0 sm:h-80">
            <Image
              src={heroUrl}
              alt=""
              fill
              sizes="(min-width: 1024px) 976px, 100vw"
              loading="eager"
              fetchPriority="high"
              className="object-cover"
            />
            <div className="absolute inset-0 bg-linear-to-t from-board via-board/70 to-board/0" aria-hidden="true" />
            <h1 className="absolute inset-x-4 bottom-4 text-display font-semibold sm:inset-x-6 sm:bottom-6">
              {game.info.title}
            </h1>
          </div>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <Image
              src={game.info.thumb}
              alt={`Cover art of ${game.info.title}`}
              width={400}
              height={225}
              unoptimized
              loading="eager"
              fetchPriority="high"
              className="h-auto w-full border-2 border-line bg-raised object-cover sm:w-64"
            />
            <h1 className="text-display font-semibold">{game.info.title}</h1>
          </div>
        )}
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          {advice && <BuyOrWaitBadge result={advice} />}
          {/* Depends on who is logged in, so it streams in separately. */}
          <Suspense fallback={<div className="h-12" aria-hidden="true" />}>
            <WishlistButton gameId={loaded.id} />
          </Suspense>
        </div>
      </header>

      <section aria-label="Price summary" className="grid gap-4 sm:grid-cols-2">
        <div className="grid grid-cols-2 gap-px bg-line sm:col-span-1">
          <div className="flex flex-col gap-2 bg-panel p-4">
            <p className="label-caps">Best now</p>
            {/* Big type is only for real prices; words stay small so they fit at 360 px. */}
            {best ? (
              <p className="font-mono text-title tabular-nums">{formatPrice(best.price)}</p>
            ) : (
              <p className="text-body text-muted">{game.skippedOffers > 0 ? "Price unavailable" : "Not on sale"}</p>
            )}
            {best && <p className="text-caption text-muted">at {stores[best.storeID]?.storeName ?? "unknown store"}</p>}
          </div>
          <div className="flex flex-col gap-2 bg-panel p-4">
            <p className="label-caps">Lowest ever</p>
            {/* Unknown history is said plainly; it never becomes $0. */}
            {lowestEver ? (
              <p className="font-mono text-title tabular-nums">{formatPrice(lowestEver.price)}</p>
            ) : (
              <p className="text-body text-muted">Unknown</p>
            )}
            {lowestEver?.date ? (
              <p className="text-caption text-muted">
                on{" "}
                <time dateTime={new Date(lowestEver.date * 1000).toISOString()}>{formatDate(lowestEver.date)}</time>
              </p>
            ) : (
              !lowestEver && <p className="text-caption text-muted">No price history from CheapShark</p>
            )}
          </div>
        </div>
        {/* A savings claim needs both a real price and a real normal price. */}
        {best && best.retailPrice !== null && (
          <SavingsReceipt
            title={game.info.title}
            storeName={stores[best.storeID]?.storeName ?? "unknown store"}
            price={best.price}
            normalPrice={best.retailPrice}
            lowestEver={lowestEver?.price ?? null}
          />
        )}
      </section>

      <section aria-labelledby="offers-heading" className="flex flex-col gap-4">
        <h2 id="offers-heading" className="text-title font-semibold">
          All store offers
        </h2>

        {game.skippedOffers > 0 && (
          <p className="text-caption text-muted">
            {game.skippedOffers === 1 ? "1 store offer is" : `${game.skippedOffers} store offers are`} not shown
            because CheapShark sent no valid price for it.
          </p>
        )}

        {offers.length === 0 ? (
          <StateMessage
            kind="empty"
            title={game.skippedOffers > 0 ? "No valid prices right now." : "No store is selling this game right now."}
          >
            Check back later: CheapShark updates prices several times a day.
          </StateMessage>
        ) : (
          <ol>
            {offers.map((offer, index) => {
              const store = stores[offer.storeID];
              const storeName = store?.storeName ?? `Store #${offer.storeID}`;
              const rating = ratings[offer.dealID]; // by deal, not store: editions differ
              const percentOff = discountPercent(offer.price, offer.retailPrice);
              return (
                <li
                  key={offer.dealID}
                  className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-b border-line py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] ${
                    index === 0 ? "border-l-4 border-l-buy pl-4" : ""
                  }`}
                >
                  {store ? (
                    // Decorative: the store name is written right next to it.
                    <Image
                      src={storeLogoUrl(store)}
                      alt=""
                      width={32}
                      height={32}
                      unoptimized
                      className="size-8 shrink-0 object-contain"
                    />
                  ) : (
                    <span className="size-8" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p className="font-medium">
                      {storeName}
                      {index === 0 && <span className="ml-2 font-mono text-caption text-buy">CHEAPEST</span>}
                    </p>
                    <p className="flex flex-wrap gap-x-2 text-caption text-muted">
                      {percentOff !== null ? (
                        <span>−{percentOff}%</span>
                      ) : (
                        offer.retailPrice !== null && <span>Full price</span>
                      )}
                      {offer.retailPrice !== null && offer.retailPrice > offer.price && (
                        <s className="font-mono tabular-nums">
                          <span className="sr-only">was </span>
                          {formatPrice(offer.retailPrice)}
                        </s>
                      )}
                      {rating !== undefined && <RarityLabel dealRating={rating} />}
                    </p>
                  </div>
                  <p className="text-right font-mono text-title-sm tabular-nums">{formatPrice(offer.price)}</p>
                  <a
                    href={dealRedirectUrl(offer.dealID)}
                    target="_blank"
                    rel="nofollow noopener noreferrer"
                    className={`col-span-3 sm:col-span-1 ${index === 0 ? "btn-primary" : "btn-secondary"}`}
                  >
                    Go to store<span className="sr-only"> {storeName} (opens in a new tab)</span>
                  </a>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Saves today's real best price for future price-history charts (renders nothing). */}
      {best && (
        <Suspense fallback={null}>
          <PriceSnapshotRecorder gameId={loaded.id} bestPrice={best.price} storeId={best.storeID} />
        </Suspense>
      )}
    </article>
  );
}
