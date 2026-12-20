/**
 * "Buy or Wait" rule from PROJECT_SPEC.md §3, kept in one pure function so
 * it is easy to explain, test and reuse (e.g. later on the wishlist).
 *
 *   BUY        current best price ≤ cheapest price ever × 1.10
 *   GOOD DEAL  otherwise, if CheapShark's Deal Rating ≥ 8
 *   WAIT       otherwise
 *
 * If CheapShark has no all-time low for the game (null), BUY is impossible and
 * no reason may claim a comparison with the low: unknown is not zero (H1).
 *
 * Prices are compared in whole cents to avoid floating-point surprises
 * (e.g. 2.28 × 1.1 = 2.5080000000000005 in JavaScript). The 10 % limit itself
 * is never rounded: "price ≤ low × 110 / 100" is checked as
 * "price × 100 ≤ low × 110", which uses whole numbers only. So for a $2.28
 * low the limit is the exact $2.508, and $2.51 is not BUY (audit task L3).
 */

export type Verdict = "BUY" | "GOOD DEAL" | "WAIT";

/** "Close to the all-time low" = at most 110 % of it (within 10 %). */
export const BUY_MARGIN_PERCENT = 110;
/** CheapShark Deal Rating (0–10) that counts as a good deal. */
export const GOOD_DEAL_RATING = 8;

export type BuyOrWaitInput = {
  /** Lowest price any store charges right now. */
  currentBestPrice: number;
  /** Lowest price CheapShark has ever recorded for this game, or null if unknown. */
  cheapestPriceEver: number | null;
  /** Best Deal Rating among current offers, or null if unknown. */
  dealRating: number | null;
};

export type BuyOrWaitResult = {
  verdict: Verdict;
  /** One sentence shown under the badge so users understand why. */
  reason: string;
};

function toCents(price: number): number {
  return Math.round(price * 100);
}

/**
 * Wishlist rule from PROJECT_SPEC.md §3: "target reached" when the current
 * best price is at or below the user's target price.
 */
export function isTargetReached(currentBestPrice: number, targetPrice: number): boolean {
  return toCents(currentBestPrice) <= toCents(targetPrice);
}

export function getBuyOrWait(input: BuyOrWaitInput): BuyOrWaitResult {
  const { currentBestPrice, cheapestPriceEver, dealRating } = input;

  const lowKnown = cheapestPriceEver !== null;

  // Both sides are whole numbers, so nothing is rounded before comparing.
  if (lowKnown && toCents(currentBestPrice) * 100 <= toCents(cheapestPriceEver) * BUY_MARGIN_PERCENT) {
    return {
      verdict: "BUY",
      reason: "The best price now is within 10% of the lowest price ever.",
    };
  }

  if (dealRating !== null && dealRating >= GOOD_DEAL_RATING) {
    return {
      verdict: "GOOD DEAL",
      reason: lowKnown
        ? `Not an all-time low, but CheapShark rates the deal ${dealRating.toFixed(1)}/10.`
        : `CheapShark rates the deal ${dealRating.toFixed(1)}/10. Its lowest price ever is unknown.`,
    };
  }

  return {
    verdict: "WAIT",
    reason: lowKnown
      ? "The price is well above its all-time low. It has been cheaper before."
      : "No price history is known for this game, so there is no sign this is a bargain.",
  };
}

/* ------------------------------------------------------------------ */
/* Deal Rating shown as "item rarity" (visual design only)             */
/* ------------------------------------------------------------------ */

export type Rarity = "legendary" | "epic" | "rare" | "common";

/**
 * Groups CheapShark's Deal Rating (0–10) into four bands, borrowed from RPG
 * loot colours, so a list can be scanned quickly. It changes no data: the
 * number is always shown next to the band. "Epic" starts at 8, the same
 * threshold as the GOOD DEAL verdict, so the two never disagree.
 */
export const RARITY_THRESHOLDS = { legendary: 9, epic: GOOD_DEAL_RATING, rare: 6.5 } as const;

export function getRarity(dealRating: number): Rarity {
  if (dealRating >= RARITY_THRESHOLDS.legendary) return "legendary";
  if (dealRating >= RARITY_THRESHOLDS.epic) return "epic";
  if (dealRating >= RARITY_THRESHOLDS.rare) return "rare";
  return "common";
}

/** Money saved compared with the store's normal price, in whole cents. */
export function getSavings(price: number, normalPrice: number): number {
  return Math.max(0, toCents(normalPrice) - toCents(price)) / 100;
}
