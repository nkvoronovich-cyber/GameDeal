/**
 * Typed, server-only client for the CheapShark API (https://apidocs.cheapshark.com).
 *
 * Why it looks like this:
 * - `import "server-only"` makes the build fail if a Client Component ever
 *   imports this file, so the browser never talks to CheapShark directly
 *   (AGENTS.md hard rule 1).
 * - Every exported function starts with `"use cache"` + `cacheLife(...)`.
 *   This project runs Next.js with Cache Components enabled, where the old
 *   `fetch(url, { next: { revalidate: 600 } })` option no longer caches
 *   anything; `cacheLife({ revalidate: 600 })` is the equivalent. Results are
 *   reused for 10 minutes, which keeps us well inside CheapShark's rate limits.
 * - Inputs are validated with zod before a request is built. Responses are
 *   checked record by record in lib/cheapsharkParse.ts, which turns string
 *   prices ("24.10") into numbers but keeps a missing or invalid price as
 *   "unknown" instead of 0 (audit task H1).
 */
import "server-only";
import { cacheLife } from "next/cache";
import { z } from "zod";
import {
  normalizeDeals,
  normalizeGame,
  normalizeGameMap,
  normalizeSearchResults,
  ratingsByDealId,
  type Deal,
  type ParsedGameDetails,
  type SearchResult,
} from "./cheapsharkParse";
import { gameIdSchema, pageSizeSchema, searchQuerySchema } from "./validation";

export type { Deal, GameOffer, SearchResult } from "./cheapsharkParse";

/**
 * A game as the app uses it: parsed data plus WHEN it was observed.
 * `observedAt` is stamped inside the cached function the moment a fresh,
 * successful answer arrives, so it is stored with the cached result: every
 * cache hit returns the original time, and a failed refresh (which throws)
 * never produces a newer one. Price snapshots are dated by it (audit task H2).
 */
export type GameDetails = ParsedGameDetails & { observedAt: string };

const API_BASE = apiBase();
const SITE_BASE = "https://www.cheapshark.com";

// CheapShark rejects requests without a descriptive User-Agent (HTTP 400).
// Set CHEAPSHARK_USER_AGENT in .env.local to add your own contact details.
const USER_AGENT =
  process.env.CHEAPSHARK_USER_AGENT ?? "GameDeal/0.1 (university coursework project)";

/**
 * The real API, unless the integration test (tests/integration/) points the
 * app at its local fixture server with CHEAPSHARK_API_BASE. Only a loopback
 * address is accepted: any other value is a configuration mistake, so the
 * app stops instead of silently calling the real API or an unknown host.
 */
function apiBase(): string {
  const override = process.env.CHEAPSHARK_API_BASE;
  if (!override) return "https://www.cheapshark.com/api/1.0";
  if (!/^http:\/\/127\.0\.0\.1:\d{2,5}\/api\/1\.0$/.test(override)) {
    throw new Error("CHEAPSHARK_API_BASE must look like http://127.0.0.1:<port>/api/1.0 (test fixtures only).");
  }
  return override;
}

/* ------------------------------------------------------------------ */
/* Store list schema (game, deal and search data: lib/cheapsharkParse.ts) */
/* ------------------------------------------------------------------ */

const storeSchema = z.object({
  storeID: z.string(),
  storeName: z.string(),
  isActive: z.number(),
  images: z.object({ logo: z.string(), icon: z.string() }),
});

export type Store = z.infer<typeof storeSchema>;

/* ------------------------------------------------------------------ */
/* Shared request helper                                               */
/* ------------------------------------------------------------------ */

/**
 * GET a CheapShark endpoint and turn the JSON into app data with `parse`.
 * Returns `null` on 404 (e.g. unknown game id) so callers can show a
 * "not found" page; any other failure throws and is handled by the page.
 */
async function requestCheapShark<T>(
  path: string,
  params: Record<string, string>,
  parse: (json: unknown) => T,
): Promise<T | null> {
  const url = `${API_BASE}${path}?${new URLSearchParams(params)}`;
  const response = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000), // don't hang the page forever
  });

  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`CheapShark ${path} failed with HTTP ${response.status}`);
  }

  return parse(await response.json());
}

/* ------------------------------------------------------------------ */
/* Public functions                                                    */
/* ------------------------------------------------------------------ */

/** Current deals, best Deal Rating first. Used on the home page. */
export async function getTopDeals(pageSize = 20): Promise<Deal[]> {
  "use cache";
  cacheLife({ revalidate: 600, expire: 3600 }); // fresh for 10 min

  const size = pageSizeSchema.parse(pageSize);
  const deals = await requestCheapShark(
    "/deals",
    { sortBy: "Deal Rating", pageSize: String(size), onSale: "1" },
    normalizeDeals,
  );
  return deals ?? [];
}

/** Games whose title matches `title`. Used on /search. */
export async function searchGames(title: string): Promise<SearchResult[]> {
  "use cache";
  cacheLife({ revalidate: 600, expire: 3600 });

  const query = searchQuerySchema.parse(title);
  const results = await requestCheapShark(
    "/games",
    { title: query, limit: "30" },
    normalizeSearchResults,
  );
  return results ?? [];
}

/**
 * One game with every valid store offer, cheapest first, plus the cheapest
 * price ever recorded (null if unknown). Returns `null` if the id does not exist.
 */
export async function getGameDetails(id: string): Promise<GameDetails | null> {
  "use cache";
  cacheLife({ revalidate: 600, expire: 3600 });

  const gameId = gameIdSchema.parse(id);
  // For an unknown id CheapShark answers 404 with `[]`, so accept an array
  // too and treat it as "not found".
  const data = await requestCheapShark("/games", { id: gameId }, (json) => json);
  if (data === null || Array.isArray(data)) return null;

  const game = normalizeGame(data);
  // A 200 answer we cannot read is a provider problem, not a missing game.
  if (!game) throw new Error("CheapShark /games returned a game record without a usable title");
  return { ...game, observedAt: new Date().toISOString() };
}

/**
 * Result of a batch lookup. A game id can end up in one of three places:
 * - `games`: CheapShark answered and the record was usable;
 * - `failedIds`: its batch request failed (timeout, 429, 5xx), so we know nothing;
 * - neither: CheapShark answered but had no usable record for it (unknown id
 *   or a malformed record). Both of the last two mean "price unavailable".
 */
export type GamesLookup = { games: Record<string, GameDetails>; failedIds: string[] };

/**
 * Current prices for many games at once (used by the wishlist page).
 * CheapShark accepts up to 25 ids per request, so a 50-game wishlist needs
 * only 2 requests instead of 50. Each chunk is cached separately and can fail
 * on its own (audit task M5): `Promise.allSettled` keeps the chunks that
 * worked instead of throwing everything away because one request failed.
 */
export async function getGamesByIds(ids: string[]): Promise<GamesLookup> {
  const validIds = [...new Set(ids.map((id) => gameIdSchema.parse(id)))].sort();
  const chunks: string[][] = [];
  for (let i = 0; i < validIds.length; i += 25) chunks.push(validIds.slice(i, i + 25));

  const results = await Promise.allSettled(chunks.map((chunk) => getGamesChunk(chunk.join(","))));
  const lookup: GamesLookup = { games: {}, failedIds: [] };
  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      Object.assign(lookup.games, result.value);
    } else {
      console.error(`Price batch ${index + 1} of ${chunks.length} failed`, result.reason);
      lookup.failedIds.push(...chunks[index]);
    }
  });
  return lookup;
}

async function getGamesChunk(idList: string): Promise<Record<string, GameDetails>> {
  "use cache";
  cacheLife({ revalidate: 600, expire: 3600 });

  const games = await requestCheapShark("/games", { ids: idList }, normalizeGameMap);
  const observedAt = new Date().toISOString(); // one answer, one observation time
  const stamped: Record<string, GameDetails> = {};
  for (const [id, game] of Object.entries(games ?? {})) stamped[id] = { ...game, observedAt };
  return stamped; // offers already sorted cheapest first by normalizeGame
}

/**
 * Deal Rating of each current deal of one game, keyed by DEAL id (two
 * editions at one store have different deal ids and their own ratings).
 * The game-details endpoint does not include Deal Rating, so we ask the
 * /deals endpoint for that exact title and keep only this game's rows.
 * Use bestMatchedRating() to ignore ratings of deals that are no longer offered.
 */
export async function getDealRatings(
  gameId: string,
  title: string,
): Promise<Record<string, number>> {
  "use cache";
  cacheLife({ revalidate: 600, expire: 3600 });

  const id = gameIdSchema.parse(gameId);
  const deals = await requestCheapShark(
    "/deals",
    { title: title.slice(0, 100), exact: "1", pageSize: "60" },
    normalizeDeals,
  );
  return ratingsByDealId(deals ?? [], id);
}

/** All stores CheapShark knows. Store names rarely change: cache for a day. */
export async function getStores(): Promise<Store[]> {
  "use cache";
  cacheLife("days");

  const stores = await requestCheapShark("/stores", {}, (json) => z.array(storeSchema).parse(json));
  return stores ?? [];
}

/* ------------------------------------------------------------------ */
/* Small helpers (no network)                                          */
/* ------------------------------------------------------------------ */

/** Turn the store list into a lookup table: storeID → Store. */
export function indexStores(stores: Store[]): Record<string, Store> {
  return Object.fromEntries(stores.map((store) => [store.storeID, store]));
}

/**
 * Display name of a store. If the store list could not be loaded (or does
 * not know this id) the offer is still shown, under its number (audit M5).
 */
export function storeNameOf(stores: Record<string, Store>, storeID: string): string {
  return stores[storeID]?.storeName ?? `Store #${storeID}`;
}

/**
 * The store list as a lookup table, or an empty table if it cannot be
 * loaded. Store names are decoration: prices must not disappear with them.
 */
export async function getStoreIndexOrEmpty(): Promise<Record<string, Store>> {
  try {
    return indexStores(await getStores());
  } catch (error) {
    console.error("Could not load the store list; showing store numbers instead", error);
    return {};
  }
}

/** Absolute URL of a store's logo (CheapShark returns a relative path). */
export function storeLogoUrl(store: Store): string {
  return `${SITE_BASE}${store.images.logo}`;
}

/**
 * Link that sends the user to the store. CheapShark asks clients to use
 * their redirect URL. Deal ids arrive already URL-encoded.
 */
export function dealRedirectUrl(dealID: string): string {
  return `${SITE_BASE}/redirect?dealID=${dealID}`;
}
