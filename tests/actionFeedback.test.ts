/**
 * Unit tests for lib/actionFeedback.ts (audit task M6): the message shown is
 * the result of the action submitted last.
 * Run: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { actionResult, latestResult, type ActionResult } from "../lib/actionFeedback.ts";

const initial: ActionResult = { ok: true };

describe("latestResult", () => {
  it("shows nothing before any action ran", () => {
    assert.equal(latestResult(initial, initial), null);
  });

  it("picks the newest result, whichever form it came from", () => {
    const addFailed = { ok: false, message: "Your wishlist is full", at: 1000 };
    const removeOk = { ok: true, message: "Removed from your wishlist.", at: 2000 };
    assert.equal(latestResult(addFailed, removeOk), removeOk);
    assert.equal(latestResult(removeOk, addFailed), removeOk); // argument order does not matter
  });

  it("an old error never wins over a newer success (stale messages cannot come back)", () => {
    const oldError = { ok: false, message: "Could not remove the game.", at: 1000 };
    const newSuccess = { ok: true, message: "Added to your wishlist.", at: 1001 };
    assert.equal(latestResult(oldError, newSuccess)?.ok, true);
  });

  it("ignores a form that was never submitted", () => {
    const addOk = { ok: true, message: "Added to your wishlist.", at: 5 };
    assert.equal(latestResult(initial, addOk), addOk);
  });
});

describe("actionResult", () => {
  it("stamps the result with the current time", () => {
    const before = Date.now();
    const result = actionResult(false, "This game could not be found.");
    assert.equal(result.ok, false);
    assert.equal(result.message, "This game could not be found.");
    assert.ok(result.at !== undefined && result.at >= before && result.at <= Date.now());
  });
});
