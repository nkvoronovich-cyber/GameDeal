/**
 * /sitemap.xml: tells search engines which public pages exist.
 * Lists the home page and the game pages of today's top deals, taken from the
 * same cached CheapShark lookup the home page uses (lib/cheapshark.ts
 * getTopDeals), so building the sitemap costs no extra API call.
 * Search, account, wishlist and auth pages are left out on purpose: they are
 * personal or `noindex`.
 *
 * With Cache Components a sitemap is prerendered only with "use cache"
 * (Next.js sitemap docs); it is regenerated at most every 10 minutes like
 * the deals themselves. No `lastModified`: we do not know when a game page
 * really changed, and an invented date would mislead crawlers.
 */
import type { MetadataRoute } from "next";
import { cacheLife } from "next/cache";
import { getTopDeals } from "@/lib/cheapshark";
import { getSiteUrl } from "@/lib/supabase/config";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  "use cache";
  cacheLife({ revalidate: 600, expire: 3600 });

  const site = getSiteUrl();
  const entries: MetadataRoute.Sitemap = [{ url: `${site}/`, changeFrequency: "hourly", priority: 1 }];

  try {
    const deals = await getTopDeals(20);
    const gameIds = [...new Set(deals.map((deal) => deal.gameID))]; // one entry per game
    for (const id of gameIds) {
      entries.push({ url: `${site}/game/${id}`, changeFrequency: "hourly", priority: 0.7 });
    }
  } catch (error) {
    // CheapShark down: the sitemap still lists the home page.
    console.error("Sitemap: top deals unavailable", error);
  }
  return entries;
}
