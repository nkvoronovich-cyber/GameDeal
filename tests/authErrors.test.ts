/**
 * Unit tests for lib/supabase/authErrors.ts (audit task M1): an outage must
 * not be mistaken for "logged out", and a rejected session must not be
 * mistaken for an outage. The error shapes are the ones supabase-js returns.
 * Run: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isTemporaryAuthError } from "../lib/supabase/authErrors.ts";

describe("isTemporaryAuthError", () => {
  const temporary = [
    { name: "AuthRetryableFetchError", status: 0 }, // network error / fetch failed
    { name: "AuthRetryableFetchError", status: 503 },
    { name: "AuthUnknownError" }, // the answer was not even JSON
    { name: "AuthApiError", status: 500 },
    { name: "AuthApiError", status: 429 }, // rate limited
  ];
  for (const error of temporary) {
    it(`${error.name} ${error.status ?? ""} is temporary: show "try again", keep the session`, () => {
      assert.equal(isTemporaryAuthError(error), true);
    });
  }

  const rejected = [
    { name: "AuthSessionMissingError", status: 400 }, // no cookie at all
    { name: "AuthApiError", status: 403 }, // session_not_found: revoked / logged out elsewhere
    { name: "AuthApiError", status: 401 }, // bad or expired token
    { name: "AuthInvalidJwtError", status: 400 },
  ];
  for (const error of rejected) {
    it(`${error.name} ${error.status} means "not logged in"`, () => {
      assert.equal(isTemporaryAuthError(error), false);
    });
  }

  it("no error is not an outage", () => {
    assert.equal(isTemporaryAuthError(null), false);
    assert.equal(isTemporaryAuthError(undefined), false);
  });
});
