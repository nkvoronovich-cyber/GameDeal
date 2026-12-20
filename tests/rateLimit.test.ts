/**
 * Unit tests for lib/rateLimit.ts (fixed-window rate limiter), with a fake
 * clock so no test has to wait.
 * Run: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRateLimiter } from "../lib/rateLimit.ts";

describe("createRateLimiter", () => {
  it("allows `limit` attempts in a window and refuses the next one", () => {
    let time = 0;
    const hit = createRateLimiter({ limit: 3, windowMs: 60_000, now: () => time });
    assert.deepEqual([hit("ip"), hit("ip"), hit("ip")].map((r) => r.allowed), [true, true, true]);
    time = 20_000;
    const fourth = hit("ip");
    assert.equal(fourth.allowed, false);
    assert.equal(fourth.retryAfterMs, 40_000); // the window started at 0 and lasts 60 s
  });

  it("starts a new window when the old one is over", () => {
    let time = 0;
    const hit = createRateLimiter({ limit: 1, windowMs: 1000, now: () => time });
    assert.equal(hit("ip").allowed, true);
    assert.equal(hit("ip").allowed, false);
    time = 1000;
    assert.equal(hit("ip").allowed, true);
  });

  it("counts each key separately", () => {
    const hit = createRateLimiter({ limit: 1, windowMs: 1000, now: () => 0 });
    assert.equal(hit("a").allowed, true);
    assert.equal(hit("b").allowed, true);
    assert.equal(hit("a").allowed, false);
  });
});
