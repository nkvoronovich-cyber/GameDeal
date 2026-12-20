/**
 * Unit tests for lib/cheapsharkParse.ts: "unknown is not zero" (audit task H1).
 * Raw inputs are shaped like real CheapShark JSON (prices as strings).
 * Run: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bestMatchedRating,
  discountPercent,
  normalizeDeals,
  normalizeGame,
  normalizeGameMap,
  normalizeSearchResults,
  parseMoney,
  parseRating,
  ratingsByDealId,
} from "../lib/cheapsharkParse.ts";
import { getBuyOrWait, isTargetReached } from "../lib/dealLogic.ts";
import { formatPrice } from "../lib/format.ts";

const offer = (dealID: string, storeID: string, price: unknown, retailPrice: unknown = "19.99") => ({ dealID, storeID, price, retailPrice });
const game = (deals: unknown[], cheapestPriceEver: unknown = { price: "3.00", date: 1700000000 }) => ({
  info: { title: "Test Game", thumb: "https://example.com/t.jpg", steamAppID: null },
  cheapestPriceEver,
  deals,
});

describe("parseMoney: only real prices become numbers", () => {
  it("accepts plain decimals and finite numbers within numeric(8,2)", () => {
    assert.equal(parseMoney("24.10"), 24.1);
    assert.equal(parseMoney("4.99"), 4.99);
    assert.equal(parseMoney("0.00"), 0);
    assert.equal(parseMoney("0"), 0);
    assert.equal(parseMoney(4.99), 4.99);
    assert.equal(parseMoney("999999.99"), 999999.99);
  });

  it("rejects blank, whitespace, boolean, null, negative, non-finite, excessive precision and too large", () => {
    for (const bad of [null, undefined, "", " ", " 4.99", "4.99 ", true, false, "-1", -1, "-0.01", "NaN", "Infinity", NaN, Infinity, "4.999", 4.999, "1e3", 1e21, "1000000.00", "4,99", "$4.99", "abc", {}, []]) {
      assert.equal(parseMoney(bad), null, `${JSON.stringify(bad)} should not be a price`);
    }
  });
});

describe("parseRating", () => {
  it("accepts 0–10, rejects missing and out-of-range values", () => {
    assert.equal(parseRating("9.5"), 9.5);
    assert.equal(parseRating("10.0"), 10);
    assert.equal(parseRating(0), 0);
    for (const bad of [null, undefined, "", "11", 11, "-1", "abc", true, NaN, "10.5"]) {
      assert.equal(parseRating(bad), null, `${JSON.stringify(bad)} should not be a rating`);
    }
  });
});

describe("normalizeGame: offers", () => {
  it("offers of null and $4.99: $4.99 wins and a $1 target stays unmet", () => {
    const result = normalizeGame(game([offer("a", "7", null), offer("b", "1", "4.99")]));
    assert.ok(result);
    assert.equal(result.offers.length, 1);
    assert.equal(result.offers[0].price, 4.99);
    assert.equal(result.skippedOffers, 1);
    assert.equal(isTargetReached(result.offers[0].price, 1), false);
  });

  it("invalid prices never become offers, in any order", () => {
    const bad = ["", " ", true, "-1", "Infinity", "4.999", undefined].map((price, i) => offer(`bad${i}`, "2", price));
    for (const deals of [[...bad, offer("ok", "1", "7.50")], [offer("ok", "1", "7.50"), ...bad]]) {
      const result = normalizeGame(game(deals));
      assert.deepEqual(result?.offers.map((o) => o.price), [7.5]);
      assert.equal(result?.skippedOffers, bad.length);
    }
  });

  it("a genuine zero is still Free and meets a zero target", () => {
    const result = normalizeGame(game([offer("free", "1", "0.00")]));
    assert.equal(result?.offers[0].price, 0);
    assert.equal(formatPrice(result!.offers[0].price), "Free");
    assert.equal(isTargetReached(0, 0), true);
  });

  it("no valid current price: no offers at all (so no Free, verdict, target or snapshot)", () => {
    const result = normalizeGame(game([offer("a", "1", ""), offer("b", "7", "abc")]));
    assert.deepEqual(result?.offers, []);
    assert.equal(result?.skippedOffers, 2);
  });

  it("offers with a bad store id or deal id are skipped, not trusted", () => {
    const result = normalizeGame(game([offer("x&y=1", "1", "1.00"), offer("ok", "abc", "1.00"), offer("ok2", "3", "2.00")]));
    assert.deepEqual(result?.offers.map((o) => o.dealID), ["ok2"]);
  });

  it("a missing retail price stays unknown (no invented discount)", () => {
    const result = normalizeGame(game([offer("a", "1", "5.00", null)]));
    assert.equal(result?.offers[0].retailPrice, null);
    assert.equal(discountPercent(5, null), null);
  });
});

describe("normalizeGame: all-time low", () => {
  it("missing or invalid history is null, never a zero low", () => {
    const missingKey = { info: { title: "T", thumb: "", steamAppID: null }, deals: [offer("a", "1", "5.00")] };
    assert.equal(normalizeGame(missingKey)?.lowestEver, null);
    for (const low of [null, {}, { price: null, date: 1 }, { price: "", date: 1 }, { price: "-2", date: 1 }]) {
      const result = normalizeGame(game([offer("a", "1", "5.00")], low));
      assert.equal(result?.lowestEver, null, JSON.stringify(low));
      assert.deepEqual(result?.offers.map((o) => o.price), [5]); // prices are kept
    }
  });

  it("a valid low with a bad date keeps the price", () => {
    const result = normalizeGame(game([], { price: "2.28", date: "yesterday" }));
    assert.deepEqual(result?.lowestEver, { price: 2.28, date: null });
  });

  it("without a known low there is no BUY claim", () => {
    // getBuyOrWait now takes null for an unknown low (see dealLogic tests).
    const result = getBuyOrWait({ currentBestPrice: 0.01, cheapestPriceEver: null, dealRating: null });
    assert.notEqual(result.verdict, "BUY");
  });
});

describe("ratings are matched by deal id", () => {
  const offers = normalizeGame(game([offer("std", "1", "4.99"), offer("deluxe", "1", "9.99")]))!.offers;
  const rows = (order: "a" | "b") => {
    const list = [
      { dealID: "std", gameID: "612", storeID: "1", title: "T", salePrice: "4.99", normalPrice: "19.99", dealRating: "4.0", thumb: "" },
      { dealID: "deluxe", gameID: "612", storeID: "1", title: "T", salePrice: "9.99", normalPrice: "19.99", dealRating: "9.0", thumb: "" },
      { dealID: "expired", gameID: "612", storeID: "11", title: "T", salePrice: "1.00", normalPrice: "19.99", dealRating: "10.0", thumb: "" },
      { dealID: "other", gameID: "999", storeID: "1", title: "T", salePrice: "1.00", normalPrice: "19.99", dealRating: "10.0", thumb: "" },
    ];
    return order === "a" ? list : [...list].reverse();
  };

  it("two deals at one store keep their own scores (9 and 4), in any order", () => {
    for (const order of ["a", "b"] as const) {
      const ratings = ratingsByDealId(normalizeDeals(rows(order)), "612");
      assert.equal(ratings.std, 4);
      assert.equal(ratings.deluxe, 9);
      assert.equal(ratings.other, undefined); // another game with the same title
    }
  });

  it("an unmatched higher rating (expired deal, 10) does not count", () => {
    const ratings = ratingsByDealId(normalizeDeals(rows("a")), "612");
    assert.equal(bestMatchedRating(offers, ratings), 9);
    assert.equal(bestMatchedRating(offers.slice(0, 1), ratings), 4);
  });

  it("an unmatched rating cannot change the verdict", () => {
    const onlyStd = normalizeGame(game([offer("std", "1", "4.99")]))!.offers;
    const ratings = ratingsByDealId(normalizeDeals(rows("b")), "612");
    const rating = bestMatchedRating(onlyStd, ratings);
    assert.equal(rating, 4);
    assert.equal(getBuyOrWait({ currentBestPrice: 4.99, cheapestPriceEver: 3, dealRating: rating }).verdict, "WAIT");
  });

  it("missing or out-of-range ratings give no score", () => {
    const deals = normalizeDeals([
      { dealID: "a", gameID: "612", storeID: "1", title: "T", salePrice: "1.00", normalPrice: "2.00", dealRating: "11", thumb: "" },
      { dealID: "b", gameID: "612", storeID: "1", title: "T", salePrice: "1.00", normalPrice: "2.00", thumb: "" },
    ]);
    assert.deepEqual(deals.map((d) => d.dealRating), [null, null]);
    assert.deepEqual(ratingsByDealId(deals, "612"), {});
  });
});

describe("lists: one bad record never discards the rest", () => {
  it("/deals drops rows without a valid sale price or id", () => {
    const deals = normalizeDeals([
      { dealID: "a", gameID: "1", storeID: "1", title: "Good", salePrice: "3.00", normalPrice: "9.99", dealRating: "9.0", thumb: "" },
      { dealID: "b", gameID: "2", storeID: "1", title: "Blank", salePrice: "", normalPrice: "9.99", dealRating: "9.0", thumb: "" },
      { dealID: "c", gameID: "3", storeID: "1", title: "Text", salePrice: "abc", normalPrice: "9.99", dealRating: "9.0", thumb: "" },
      { dealID: "d", gameID: "x", storeID: "1", title: "Bad id", salePrice: "1.00", normalPrice: "9.99", dealRating: "9.0", thumb: "" },
    ]);
    assert.deepEqual(deals.map((d) => d.title), ["Good"]);
  });

  it("search keeps a game with an unknown price, as null (not Free)", () => {
    const results = normalizeSearchResults([
      { gameID: "1", external: "A", cheapest: "", thumb: "" },
      { gameID: "2", external: "B", cheapest: "0.00", thumb: "" },
    ]);
    assert.deepEqual(results.map((r) => r.cheapest), [null, 0]);
  });

  it("/games?ids keeps valid games when another one is malformed", () => {
    const map = normalizeGameMap({ "612": game([offer("a", "1", "2.49")]), "613": { info: null }, "bad-id": game([]) });
    assert.deepEqual(Object.keys(map), ["612"]);
  });

  it("a non-list answer is a provider error, not an empty result", () => {
    assert.throws(() => normalizeDeals({ error: "rate limited" }));
    assert.throws(() => normalizeSearchResults(null));
    assert.throws(() => normalizeGameMap([]));
  });
});

describe("discountPercent", () => {
  it("is computed from the prices shown", () => {
    assert.equal(discountPercent(12.34, 49.99), 75);
    assert.equal(discountPercent(10, 10), null);
    assert.equal(discountPercent(0, 9.99), 100);
  });
});
