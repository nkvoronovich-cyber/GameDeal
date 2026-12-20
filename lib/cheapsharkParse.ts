/**
 * Turns raw CheapShark JSON into the data the app uses, keeping "unknown"
 * different from "zero". (Audit task H1.)
 *
 * Why this file exists: the old schemas used `z.coerce.number()`, which turns
 * null, "" and false into 0. A missing price then became "Free", won the
 * comparison, met every target price and was stored as a $0 observation.
 * Here every value is checked BEFORE it becomes a number:
 *
 * - A price must be a plain decimal like "24.10" (at most 2 decimals and at
 *   most 999999.99, the database limit numeric(8,2)). Anything else is null.
 * - An offer without a valid price is not an offer: it is left out and
 *   counted, so the page can say so. One bad record never discards the rest.
 * - The all-time low and the Deal Rating are optional and independent: if
 *   they are missing, they are null, never 0, and the rest still works.
 * - Ratings are matched to offers by deal id (two editions at one store keep
 *   their own score; ratings of deals that are no longer offered are ignored).
 *
 * Pure functions only (no fetch, no server-only), so they are unit-tested in
 * tests/cheapsharkParse.test.ts. lib/cheapshark.ts does the fetching.
 */
import { z } from "zod";
// ".ts" so Node's test runner can load this file directly (tsconfig allows it).
import { dealIdSchema, gameIdSchema, storeIdSchema } from "./validation.ts";

/* ------------------------------------------------------------------ */
/* Single values                                                       */
/* ------------------------------------------------------------------ */

/** Plain decimal, 0–999999.99, at most 2 decimals. No signs, spaces or exponents. */
const MONEY_PATTERN = /^\d{1,6}(\.\d{1,2})?$/;

/** A price in US dollars, or null if the value is missing or not a valid price. */
export function parseMoney(value: unknown): number | null {
  if (typeof value === "number") {
    // String(4.999) = "4.999" and String(1e21) = "1e+21": both rejected below.
    return Number.isFinite(value) && MONEY_PATTERN.test(String(value)) ? value : null;
  }
  if (typeof value === "string" && MONEY_PATTERN.test(value)) return Number(value);
  return null; // null, undefined, "", "  ", "abc", "-1", true, objects...
}

/** CheapShark Deal Rating (0–10), or null if missing or out of range. */
export function parseRating(value: unknown): number | null {
  let rating: number;
  if (typeof value === "number") rating = value;
  else if (typeof value === "string" && /^\d{1,2}(\.\d{1,3})?$/.test(value)) rating = Number(value);
  else return null;
  return Number.isFinite(rating) && rating >= 0 && rating <= 10 ? rating : null;
}

/** Unix time in seconds, or null. */
function parseTimestamp(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

/** Discount in whole percent, computed from the two prices we show (null if unknown). */
export function discountPercent(price: number, normalPrice: number | null): number | null {
  if (normalPrice === null || normalPrice <= 0 || price >= normalPrice) return null;
  return Math.round(((normalPrice - price) / normalPrice) * 100);
}

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

// Shape checks only; the numbers stay `unknown` until parseMoney/parseRating.
// `.optional()`: in zod 4 a MISSING key fails z.unknown(), and a missing
// rating must not throw away a deal that has a valid price.
const steamAppIdSchema = z.string().regex(/^\d{1,10}$/).nullish().catch(null);

const rawDealSchema = z.object({
  dealID: dealIdSchema,
  gameID: gameIdSchema,
  storeID: storeIdSchema,
  title: z.string().min(1).max(300),
  salePrice: z.unknown().optional(),
  normalPrice: z.unknown().optional(),
  dealRating: z.unknown().optional(),
  thumb: z.string(),
  steamAppID: steamAppIdSchema,
});

const rawSearchResultSchema = z.object({
  gameID: gameIdSchema,
  external: z.string().min(1).max(300),
  cheapest: z.unknown().optional(),
  thumb: z.string(),
});

const rawOfferSchema = z.object({
  dealID: dealIdSchema,
  storeID: storeIdSchema,
  price: z.unknown().optional(),
  retailPrice: z.unknown().optional(),
});

const rawGameSchema = z.object({
  info: z.object({
    title: z.string().min(1).max(300),
    thumb: z.string(),
    steamAppID: steamAppIdSchema,
  }),
  cheapestPriceEver: z.object({ price: z.unknown().optional(), date: z.unknown().optional() }).nullish().catch(null),
  deals: z.array(z.unknown()).catch([]),
});

/** One row of /deals (a current deal). */
export type Deal = {
  dealID: string;
  gameID: string;
  storeID: string;
  title: string;
  salePrice: number;
  normalPrice: number | null;
  dealRating: number | null;
  thumb: string;
  steamAppID: string | null;
};

/** One result of /games?title=. `cheapest` is null when CheapShark gave no valid price. */
export type SearchResult = { gameID: string; external: string; cheapest: number | null; thumb: string };

/** A store's current offer for one game. Only offers with a valid price exist. */
export type GameOffer = { dealID: string; storeID: string; price: number; retailPrice: number | null };

export type ParsedGameDetails = {
  info: { title: string; thumb: string; steamAppID: string | null };
  /** Cheapest price ever recorded, or null when CheapShark gave none. */
  lowestEver: { price: number; date: number | null } | null;
  /** Valid offers, cheapest first. */
  offers: GameOffer[];
  /** Offers left out because their price was missing or invalid. */
  skippedOffers: number;
};

/** Valid /deals rows; rows with a bad id or no valid sale price are dropped. */
export function normalizeDeals(raw: unknown): Deal[] {
  if (!Array.isArray(raw)) throw new Error("CheapShark /deals: expected a list");
  const deals: Deal[] = [];
  for (const item of raw) {
    const row = rawDealSchema.safeParse(item);
    if (!row.success) continue;
    const salePrice = parseMoney(row.data.salePrice);
    if (salePrice === null) continue;
    deals.push({
      dealID: row.data.dealID,
      gameID: row.data.gameID,
      storeID: row.data.storeID,
      title: row.data.title,
      salePrice,
      normalPrice: parseMoney(row.data.normalPrice),
      dealRating: parseRating(row.data.dealRating),
      thumb: row.data.thumb,
      steamAppID: row.data.steamAppID ?? null,
    });
  }
  return deals;
}

/** Search results; a result with a bad id is dropped, a bad price becomes null. */
export function normalizeSearchResults(raw: unknown): SearchResult[] {
  if (!Array.isArray(raw)) throw new Error("CheapShark /games search: expected a list");
  const results: SearchResult[] = [];
  for (const item of raw) {
    const row = rawSearchResultSchema.safeParse(item);
    if (!row.success) continue;
    results.push({ gameID: row.data.gameID, external: row.data.external, cheapest: parseMoney(row.data.cheapest), thumb: row.data.thumb });
  }
  return results;
}

/** One game's details, or null if the record itself is unusable (no title). */
export function normalizeGame(raw: unknown): ParsedGameDetails | null {
  const game = rawGameSchema.safeParse(raw);
  if (!game.success) return null;

  const offers: GameOffer[] = [];
  let skippedOffers = 0;
  for (const item of game.data.deals) {
    const offer = rawOfferSchema.safeParse(item);
    const price = offer.success ? parseMoney(offer.data.price) : null;
    if (!offer.success || price === null) {
      skippedOffers += 1;
      continue;
    }
    offers.push({ dealID: offer.data.dealID, storeID: offer.data.storeID, price, retailPrice: parseMoney(offer.data.retailPrice) });
  }
  // Cheapest first; ties keep a stable order by deal id, whatever order CheapShark used.
  offers.sort((a, b) => a.price - b.price || a.dealID.localeCompare(b.dealID));

  const lowPrice = parseMoney(game.data.cheapestPriceEver?.price);
  return {
    info: { title: game.data.info.title, thumb: game.data.info.thumb, steamAppID: game.data.info.steamAppID ?? null },
    lowestEver: lowPrice === null ? null : { price: lowPrice, date: parseTimestamp(game.data.cheapestPriceEver?.date) },
    offers,
    skippedOffers,
  };
}

/** /games?ids= answer: id → game. Keys that are not valid ids and unusable games are left out. */
export function normalizeGameMap(raw: unknown): Record<string, ParsedGameDetails> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new Error("CheapShark /games?ids: expected an object");
  const games: Record<string, ParsedGameDetails> = {};
  for (const [id, value] of Object.entries(raw)) {
    if (!gameIdSchema.safeParse(id).success) continue;
    const game = normalizeGame(value);
    if (game) games[id] = game;
  }
  return games;
}

/* ------------------------------------------------------------------ */
/* Ratings                                                             */
/* ------------------------------------------------------------------ */

/**
 * Deal Rating per deal id, from /deals rows of ONE game. Rows of other games
 * (same title) and rows without a valid rating are ignored.
 */
export function ratingsByDealId(deals: Deal[], gameId: string): Record<string, number> {
  const ratings: Record<string, number> = {};
  for (const deal of deals) {
    if (deal.gameID === gameId && deal.dealRating !== null) ratings[deal.dealID] = deal.dealRating;
  }
  return ratings;
}

/**
 * The best rating among the game's CURRENT offers. A rating whose deal is not
 * among the offers (e.g. an expired deal) does not count. Null if none match.
 */
export function bestMatchedRating(offers: GameOffer[], ratings: Record<string, number>): number | null {
  let best: number | null = null;
  for (const offer of offers) {
    const rating = ratings[offer.dealID];
    if (rating !== undefined && (best === null || rating > best)) best = rating;
  }
  return best;
}
