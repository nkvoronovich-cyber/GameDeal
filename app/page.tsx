/**
 * Home page: search bar, a carousel of the top 3 deals, and the "departure
 * board" of today's top 20 deals sorted by CheapShark Deal Rating.
 *
 * The heading and search bar render instantly. The carousel and the board
 * sit inside <Suspense>; their data is cached (lib/cheapshark.ts), so
 * Next.js prerenders them and refreshes them every 10 minutes. Both use the
 * same cached getTopDeals(20) call, so CheapShark is asked only once.
 */
import type { Metadata } from "next";
import { Suspense } from "react";
import DealCarousel, { type CarouselSlide } from "@/components/DealCarousel";
import GameRow from "@/components/GameRow";
import ListSkeleton from "@/components/ListSkeleton";
import SearchForm from "@/components/SearchForm";
import StateMessage from "@/components/StateMessage";
import { getGameDetails, getStoreIndexOrEmpty, getTopDeals, storeNameOf, type Deal, type Store } from "@/lib/cheapshark";
import { discountPercent } from "@/lib/cheapsharkParse";
import { getBuyOrWait } from "@/lib/dealLogic";
import { hasSteamHero, steamHeroUrl } from "@/lib/steamImages";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: { absolute: "GameDeal: best PC game deals right now" },
    description:
      "Today's best PC game deals across Steam, GOG, Fanatical and more, ranked by deal rating. Search any game to compare prices.",
    alternates: { canonical: "/" },
  };
}

export default function HomePage() {
  return (
    <div className="flex flex-col gap-12">
      <section className="flex flex-col gap-4">
        <h1 className="text-display font-semibold">Find the best price for any PC game</h1>
        <p className="max-w-prose text-muted">
          Compare stores, see the lowest price ever, and know whether to buy now or wait.
        </p>
        <SearchForm />
      </section>

      <Suspense fallback={<div className="h-64 animate-pulse bg-panel sm:h-80" role="status" aria-label="Loading top deals" />}>
        <TopCarousel />
      </Suspense>

      <section aria-labelledby="top-deals-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <h2 id="top-deals-heading" className="text-title font-semibold">
            Today&apos;s departures
          </h2>
          <p className="font-mono text-caption text-muted">Top 20 deals by deal rating · refreshed every 10 minutes · USD</p>
        </div>
        <Suspense fallback={<ListSkeleton rows={8} label="Loading top deals…" />}>
          <TopDeals />
        </Suspense>
      </section>
    </div>
  );
}

/**
 * Picks the 3 best-rated deals that have large Steam artwork and works out
 * the Buy-or-Wait verdict for each. If anything fails, the carousel is
 * simply left out: the board below shows the same deals and its own error.
 */
async function TopCarousel() {
  const slides = await loadCarouselSlides();
  return slides.length > 0 ? <DealCarousel slides={slides} /> : null;
}

async function loadCarouselSlides(): Promise<CarouselSlide[]> {
  try {
    const deals = await getTopDeals(20);

    // One slide per game, only games sold on Steam (they have artwork).
    const seen = new Set<string>();
    const candidates = deals.filter((deal) => {
      if (!deal.steamAppID || seen.has(deal.gameID)) return false;
      seen.add(deal.gameID);
      return true;
    });

    // Check the first 8 candidates in parallel and keep the first 3 with artwork.
    const checks = await Promise.all(candidates.slice(0, 8).map((deal) => hasSteamHero(deal.steamAppID!)));
    const chosen = candidates.slice(0, 8).filter((_, i) => checks[i]).slice(0, 3);
    return await Promise.all(
      chosen.map(async (deal) => {
        // Needed for the all-time low; if it fails we just show no verdict.
        // An unknown low stays null (getBuyOrWait then never says BUY).
        const game = await getGameDetails(deal.gameID).catch(() => null);
        const verdict = game
          ? getBuyOrWait({
              currentBestPrice: deal.salePrice,
              cheapestPriceEver: game.lowestEver?.price ?? null,
              dealRating: deal.dealRating,
            }).verdict
          : null;
        return {
          gameId: deal.gameID,
          title: deal.title,
          imageUrl: steamHeroUrl(deal.steamAppID!),
          price: deal.salePrice,
          normalPrice: deal.normalPrice,
          savingsPercent: discountPercent(deal.salePrice, deal.normalPrice),
          dealRating: deal.dealRating,
          verdict,
        };
      }),
    );
  } catch (error) {
    console.error("Failed to build the deals carousel", error);
    return [];
  }
}

async function TopDeals() {
  let deals: Deal[];
  let stores: Record<string, Store>;
  try {
    // A failed store list only costs the names (audit M5); failed deals are an error.
    [deals, stores] = await Promise.all([getTopDeals(20), getStoreIndexOrEmpty()]);
  } catch (error) {
    // Keep the rest of the page (search) usable if CheapShark is down.
    console.error("Failed to load top deals", error);
    return (
      <StateMessage kind="error" title="Could not load deals right now.">
        The price service did not respond. You can still search, or reload the page in a minute.
      </StateMessage>
    );
  }

  if (deals.length === 0) {
    return <StateMessage kind="empty" title="No deals found at the moment." />;
  }

  return (
    <div>
      {/* Column labels, like the top row of a departure board (hidden on phones). */}
      <div
        aria-hidden="true"
        className="hidden grid-cols-[7rem_minmax(0,1fr)_auto_5rem] gap-x-4 border-b border-signal pb-2 font-mono text-caption text-signal sm:grid"
      >
        <span />
        <span>GAME</span>
        <span className="text-right">NOW</span>
        <span className="text-right">OFF</span>
      </div>
      <ul>
        {deals.map((deal) => {
          // Worked out from the two prices shown, so it always matches them.
          const percentOff = discountPercent(deal.salePrice, deal.normalPrice);
          return (
            <GameRow
              key={deal.dealID}
              gameId={deal.gameID}
              title={deal.title}
              thumb={deal.thumb}
              price={deal.salePrice}
              normalPrice={deal.normalPrice}
              dealRating={deal.dealRating}
              detail={storeNameOf(stores, deal.storeID)}
              status={percentOff !== null ? <span className="text-signal">−{percentOff}%</span> : undefined}
            />
          );
        })}
      </ul>
    </div>
  );
}
