/**
 * Unit tests for lib/validation.ts: the zod schemas that guard user input.
 * Run: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  gameIdSchema,
  logInSchema,
  safeNextPath,
  searchQuerySchema,
  signUpSchema,
  targetPriceSchema,
} from "../lib/validation.ts";

describe("gameIdSchema", () => {
  it("accepts positive integers", () => {
    assert.equal(gameIdSchema.safeParse("612").success, true);
  });
  for (const bad of ["0", "-1", "abc", "61 2", "1e5", "012", "12345678901", "612; drop table", ""]) {
    it(`rejects ${JSON.stringify(bad)}`, () => assert.equal(gameIdSchema.safeParse(bad).success, false));
  }
});

describe("searchQuerySchema", () => {
  it("trims and accepts normal text", () => assert.equal(searchQuerySchema.parse("  witcher "), "witcher"));
  it("rejects empty / whitespace", () => assert.equal(searchQuerySchema.safeParse("   ").success, false));
  it("rejects more than 100 characters", () => assert.equal(searchQuerySchema.safeParse("a".repeat(101)).success, false));
});

describe("targetPriceSchema", () => {
  it("empty means no target (null)", () => assert.equal(targetPriceSchema.parse(""), null));
  it("parses 9.99", () => assert.equal(targetPriceSchema.parse("9.99"), 9.99));
  it("accepts a European comma: 12,50", () => assert.equal(targetPriceSchema.parse("12,50"), 12.5));
  it("accepts whole numbers", () => assert.equal(targetPriceSchema.parse("20"), 20));
  for (const bad of ["-1", "1.999", "abc", "1e3", "1234567", "12.", ".5"]) {
    it(`rejects ${JSON.stringify(bad)}`, () => assert.equal(targetPriceSchema.safeParse(bad).success, false));
  }
});

describe("signUpSchema", () => {
  it("normalises the email to lower case", () => {
    const parsed = signUpSchema.parse({ email: " Alice@Example.COM ", password: "longenough" });
    assert.equal(parsed.email, "alice@example.com");
  });
  it("rejects a 7-character password", () => {
    assert.equal(signUpSchema.safeParse({ email: "a@example.com", password: "1234567" }).success, false);
  });
  it("rejects a 73-character password (bcrypt limit is 72)", () => {
    assert.equal(signUpSchema.safeParse({ email: "a@example.com", password: "x".repeat(73) }).success, false);
  });
  it("rejects an invalid email", () => {
    assert.equal(signUpSchema.safeParse({ email: "not-an-email", password: "longenough" }).success, false);
  });
  it("empty display name becomes undefined", () => {
    assert.equal(signUpSchema.parse({ email: "a@example.com", password: "longenough", displayName: "  " }).displayName, undefined);
  });
});

describe("logInSchema", () => {
  it("requires a password", () => {
    assert.equal(logInSchema.safeParse({ email: "a@example.com", password: "" }).success, false);
  });
});

describe("safeNextPath (only pages a login can return to)", () => {
  it("keeps account, wishlist and a valid game page", () => {
    assert.equal(safeNextPath("/account"), "/account");
    assert.equal(safeNextPath("/wishlist"), "/wishlist");
    assert.equal(safeNextPath("/game/612"), "/game/612");
  });
  const external = ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)"];
  const selfReferential = ["/login", "/signup", "/login?next=/wishlist"]; // would land on a form again
  const callbacks = ["/auth/confirm", "/auth/confirm?code=x&next=/wishlist", "/api/anything"];
  const otherwiseInvalid = ["wishlist", "/", "/search?q=x", "/game/012", "/game/abc", "/game/612/extra", "/wishlist?x=1", "/account#top", "", null, undefined];
  for (const bad of [...external, ...selfReferential, ...callbacks, ...otherwiseInvalid]) {
    it(`replaces ${JSON.stringify(bad)} with the fallback`, () => assert.equal(safeNextPath(bad), "/account"));
  }
});
