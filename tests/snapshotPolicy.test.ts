/**
 * Unit tests for lib/snapshotPolicy.ts (audit task H2), with a controlled
 * clock: every "now" is a fixed Date, so the midnight cases are exact.
 * Run: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_OBSERVATION_AGE_MS, checkObservation } from "../lib/snapshotPolicy.ts";

const at = (iso: string) => new Date(iso);

describe("checkObservation: dated by observation, not by write time", () => {
  it("fetched 23:59 UTC, written 00:01 UTC: stored on the EARLIER day", () => {
    const result = checkObservation("2026-12-20T23:59:00.000Z", at("2026-12-21T00:01:00.000Z"));
    assert.deepEqual(result, { ok: true, capturedAt: "2026-12-20T23:59:00.000Z", day: "2026-12-20" });
  });

  it("a fresh fetch at 00:02 UTC belongs to the new day", () => {
    const result = checkObservation("2026-12-21T00:02:00.000Z", at("2026-12-21T00:02:05.000Z"));
    assert.equal(result.ok && result.day, "2026-12-21");
  });

  it("the stored time is exactly the observation time (a cache hit keeps it)", () => {
    // The same cached observation, written by a request 9 minutes later.
    const result = checkObservation("2026-12-21T10:00:00.000Z", at("2026-12-21T10:09:00.000Z"));
    assert.equal(result.ok && result.capturedAt, "2026-12-21T10:00:00.000Z");
  });
});

describe("checkObservation: samples that are skipped", () => {
  it("too old: more than 15 minutes (stale cache, failed refresh)", () => {
    const now = at("2026-12-21T12:00:00.000Z");
    const limit = new Date(now.getTime() - MAX_OBSERVATION_AGE_MS).toISOString();
    assert.equal(checkObservation(limit, now).ok, true, "exactly 15 minutes is still accepted");
    const older = new Date(now.getTime() - MAX_OBSERVATION_AGE_MS - 1000).toISOString();
    assert.deepEqual(checkObservation(older, now), { ok: false, reason: "too-old" });
    assert.deepEqual(checkObservation("2026-12-20T23:59:00.000Z", at("2026-12-21T00:30:00.000Z")), { ok: false, reason: "too-old" });
  });

  it("future-dated: more than 1 minute ahead of the server clock", () => {
    const now = at("2026-12-21T12:00:00.000Z");
    assert.equal(checkObservation("2026-12-21T12:00:30.000Z", now).ok, true, "30 s of clock skew is tolerated");
    assert.deepEqual(checkObservation("2026-12-21T12:05:00.000Z", now), { ok: false, reason: "future" });
  });

  it("invalid: missing, not ISO UTC, impossible dates", () => {
    const now = at("2026-12-21T12:00:00.000Z");
    for (const bad of [undefined, null, "", 1766318400000, "2026-12-21", "2026-12-21T12:00:00Z", "2026-12-21T12:00:00.000+01:00", "2026-02-30T12:00:00.000Z", "yesterday"]) {
      assert.deepEqual(checkObservation(bad, now), { ok: false, reason: "invalid" }, JSON.stringify(bad));
    }
  });
});
