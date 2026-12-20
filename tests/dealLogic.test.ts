/**
 * Unit tests for lib/dealLogic.ts (Buy-or-Wait rule and "target reached").
 * Run: npm test   (uses Node's built-in test runner, no extra packages)
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getBuyOrWait, getRarity, getSavings, isTargetReached } from "../lib/dealLogic.ts";

describe("getBuyOrWait", () => {
  it("unknown all-time low: never BUY, and no reason claims a comparison with it (H1)", () => {
    const good = getBuyOrWait({ currentBestPrice: 0.01, cheapestPriceEver: null, dealRating: 9 });
    assert.equal(good.verdict, "GOOD DEAL");
    assert.doesNotMatch(good.reason, /Not an all-time low/);
    const wait = getBuyOrWait({ currentBestPrice: 0.01, cheapestPriceEver: null, dealRating: null });
    assert.equal(wait.verdict, "WAIT");
    assert.doesNotMatch(wait.reason, /above its all-time low|cheaper before/);
  });

  it("a known zero low is a real low: free now → BUY (H1)", () => {
    assert.equal(getBuyOrWait({ currentBestPrice: 0, cheapestPriceEver: 0, dealRating: null }).verdict, "BUY");
    assert.equal(getBuyOrWait({ currentBestPrice: 0.01, cheapestPriceEver: 0, dealRating: null }).verdict, "WAIT");
  });

  it("BUY when the price is within 10% of the all-time low (LEGO Batman: 2.49 vs 2.28)", () => {
    const result = getBuyOrWait({ currentBestPrice: 2.49, cheapestPriceEver: 2.28, dealRating: 7.9 });
    assert.equal(result.verdict, "BUY");
  });

  it("BUY exactly at the 10% limit (floating point safe: 2.28 × 1.1 = 2.508…)", () => {
    assert.equal(getBuyOrWait({ currentBestPrice: 2.51, cheapestPriceEver: 2.28, dealRating: null }).verdict, "BUY");
    assert.equal(getBuyOrWait({ currentBestPrice: 11.0, cheapestPriceEver: 10.0, dealRating: null }).verdict, "BUY");
  });

  it("not BUY one cent above the limit", () => {
    assert.notEqual(getBuyOrWait({ currentBestPrice: 11.01, cheapestPriceEver: 10.0, dealRating: null }).verdict, "BUY");
  });

  it("GOOD DEAL when not near the low but Deal Rating ≥ 8 (Witcher 3: 19.99 vs 7.09, rating 9.3)", () => {
    const result = getBuyOrWait({ currentBestPrice: 19.99, cheapestPriceEver: 7.09, dealRating: 9.3 });
    assert.equal(result.verdict, "GOOD DEAL");
    assert.match(result.reason, /9\.3\/10/);
  });

  it("GOOD DEAL boundary: rating exactly 8 counts, 7.9 does not", () => {
    assert.equal(getBuyOrWait({ currentBestPrice: 20, cheapestPriceEver: 5, dealRating: 8 }).verdict, "GOOD DEAL");
    assert.equal(getBuyOrWait({ currentBestPrice: 20, cheapestPriceEver: 5, dealRating: 7.9 }).verdict, "WAIT");
  });

  it("WAIT when far above the low and the rating is unknown", () => {
    assert.equal(getBuyOrWait({ currentBestPrice: 20, cheapestPriceEver: 5, dealRating: null }).verdict, "WAIT");
  });

  it("BUY rule wins over a low Deal Rating", () => {
    assert.equal(getBuyOrWait({ currentBestPrice: 5, cheapestPriceEver: 5, dealRating: 1 }).verdict, "BUY");
  });

  it("a game that was once free is only BUY while it is free", () => {
    assert.equal(getBuyOrWait({ currentBestPrice: 0, cheapestPriceEver: 0, dealRating: null }).verdict, "BUY");
    assert.equal(getBuyOrWait({ currentBestPrice: 0.01, cheapestPriceEver: 0, dealRating: null }).verdict, "WAIT");
  });
});

describe("isTargetReached", () => {
  it("reached when the price is below or equal to the target", () => {
    assert.equal(isTargetReached(2.49, 3), true);
    assert.equal(isTargetReached(2.49, 2.49), true);
  });

  it("not reached one cent above the target", () => {
    assert.equal(isTargetReached(2.5, 2.49), false);
  });

  it("compares in cents, so floating point noise does not matter", () => {
    assert.equal(isTargetReached(0.1 + 0.2, 0.3), true); // 0.30000000000000004 in JS
  });
});

describe("getRarity", () => {
  it("maps Deal Rating bands; epic starts at the GOOD DEAL threshold (8)", () => {
    assert.equal(getRarity(9.5), "legendary");
    assert.equal(getRarity(9), "legendary");
    assert.equal(getRarity(8.9), "epic");
    assert.equal(getRarity(8), "epic");
    assert.equal(getRarity(7.9), "rare");
    assert.equal(getRarity(6.5), "rare");
    assert.equal(getRarity(6.4), "common");
    assert.equal(getRarity(0), "common");
  });
});

describe("getSavings", () => {
  it("is normal price minus price, in exact cents", () => {
    assert.equal(getSavings(2.49, 19.99), 17.5);
    assert.equal(getSavings(0.1, 0.3), 0.2); // 0.3 - 0.1 = 0.19999999999999998 in JS
  });
  it("is never negative (price above the normal price)", () => {
    assert.equal(getSavings(10, 9.99), 0);
  });
});
