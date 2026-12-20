/**
 * Offline tests for the integration-test safety guards (audit task M9).
 * No network, no account: they prove that a wrong or missing target is
 * refused BEFORE any write, and that a failed cleanup makes the run fail.
 * Run: npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cleanUp } from "./integration/cleanup.mjs";
import { projectRefOf, readLiveProject, resolveTarget } from "./integration/target.mjs";

// Made-up values in the right shapes. Not real projects or keys.
const DISPOSABLE = "https://abcdefghijklmnopqrst.supabase.co";
const LIVE = "https://zyxwvutsrqponmlkjihg.supabase.co";
const good = {
  IT_SUPABASE_URL: DISPOSABLE,
  IT_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_disposable_example",
  IT_SUPABASE_SECRET_KEY: "sb_secret_disposable_example",
  IT_DISPOSABLE_CONFIRM: "abcdefghijklmnopqrst",
};
const live = { liveSupabaseUrl: LIVE, livePublishableKey: "sb_publishable_live_example" };

function refusal(env: Record<string, string | undefined>, liveProject = live): string {
  const result = resolveTarget(env, liveProject);
  assert.equal(result.ok, false, "expected a refusal");
  return (result as { reason: string }).reason;
}

describe("resolveTarget: refuses before any write", () => {
  it("accepts a complete, confirmed, separate disposable project", () => {
    const result = resolveTarget(good, live);
    assert.equal(result.ok, true);
  });

  it("missing: an empty environment", () => {
    assert.match(refusal({}), /Missing IT_SUPABASE_URL, IT_SUPABASE_PUBLISHABLE_KEY, IT_SUPABASE_SECRET_KEY, IT_DISPOSABLE_CONFIRM/);
  });

  it("missing: one variable blank", () => {
    assert.match(refusal({ ...good, IT_SUPABASE_SECRET_KEY: "  " }), /Missing IT_SUPABASE_SECRET_KEY/);
  });

  it("unapproved: confirmation absent or wrong", () => {
    assert.match(refusal({ ...good, IT_DISPOSABLE_CONFIRM: "yes" }), /must repeat the project ref/);
  });

  it("unapproved: the app's own (live) project, even when confirmed", () => {
    const env = { ...good, IT_SUPABASE_URL: LIVE, IT_DISPOSABLE_CONFIRM: "zyxwvutsrqponmlkjihg" };
    assert.match(refusal(env), /app's own project/);
  });

  it("unapproved: live project written with a trailing slash or capitals", () => {
    const env = { ...good, IT_SUPABASE_URL: `${LIVE.toUpperCase().replace("HTTPS", "https")}/`, IT_DISPOSABLE_CONFIRM: "zyxwvutsrqponmlkjihg" };
    // An upper-case host is not a valid project ref, so it is refused either way.
    assert.equal(resolveTarget(env, live).ok, false);
  });

  it("mismatched: disposable URL with the live publishable key", () => {
    assert.match(refusal({ ...good, IT_SUPABASE_PUBLISHABLE_KEY: live.livePublishableKey }), /app's own key/);
  });

  it("ambiguous: the old APP_URL variable is set", () => {
    assert.match(refusal({ ...good, APP_URL: "http://localhost:3000" }), /APP_URL is set/);
  });

  it("unsupported destinations: other hosts, paths, plain http to a remote host", () => {
    for (const url of [
      "https://example.com",
      "https://abcdefghijklmnopqrst.supabase.co/rest/v1",
      "http://abcdefghijklmnopqrst.supabase.co",
      "https://abcdefghijklmnopqrst.supabase.co.evil.example",
      "not a url",
    ]) {
      assert.match(refusal({ ...good, IT_SUPABASE_URL: url }), /must be https:\/\/<project-ref>\.supabase\.co/, url);
    }
  });

  it("wrong key types for a hosted project", () => {
    assert.match(refusal({ ...good, IT_SUPABASE_SECRET_KEY: "sb_publishable_x" }), /secret key/);
    assert.match(refusal({ ...good, IT_SUPABASE_PUBLISHABLE_KEY: "eyJhbGciOi" }), /publishable key/);
  });

  it("a local Supabase needs the confirmation word 'local'", () => {
    const local = { ...good, IT_SUPABASE_URL: "http://127.0.0.1:54321", IT_DISPOSABLE_CONFIRM: "local" };
    assert.equal(resolveTarget(local, live).ok, true);
    assert.match(refusal({ ...local, IT_DISPOSABLE_CONFIRM: "abcdefghijklmnopqrst" }), /"local"/);
  });
});

describe("projectRefOf and readLiveProject", () => {
  it("extracts the ref only from real Supabase hosts", () => {
    assert.equal(projectRefOf(DISPOSABLE), "abcdefghijklmnopqrst");
    assert.equal(projectRefOf("https://short.supabase.co"), null);
  });

  it("reads only the two public values from .env.local text", () => {
    const text = `NEXT_PUBLIC_SUPABASE_URL=${LIVE}\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_live_example"\nSUPABASE_SECRET_KEY=sb_secret_never_read\n`;
    const result = readLiveProject(text);
    assert.deepEqual(result, { liveSupabaseUrl: LIVE, livePublishableKey: "sb_publishable_live_example" });
    assert.equal(JSON.stringify(result).includes("sb_secret"), false);
  });
});

/** In-memory stand-in for the database, for the cleanup tests. */
function fakeDatabase() {
  const users = new Set(["user-a", "user-b"]);
  const rows: Record<string, { column: string; value: string }[]> = {
    wishlist_items: [
      { column: "user_id", value: "user-a" },
      { column: "user_id", value: "user-b" },
    ],
    profiles: [
      { column: "id", value: "user-a" },
      { column: "id", value: "user-b" },
    ],
    price_snapshots: [{ column: "game_id", value: "812345678" }],
  };
  const cascade = (id: string) => {
    rows.wishlist_items = rows.wishlist_items.filter((r) => r.value !== id);
    rows.profiles = rows.profiles.filter((r) => r.value !== id);
  };
  return {
    async deleteUser(id: string) {
      users.delete(id);
      cascade(id);
      return null;
    },
    async userExists(id: string) {
      return users.has(id);
    },
    async deleteSnapshots(gameIds: string[]) {
      rows.price_snapshots = rows.price_snapshots.filter((r) => !gameIds.includes(r.value));
      return null;
    },
    async countRows(table: string, column: string, values: string[]) {
      return rows[table].filter((r) => r.column === column && values.includes(r.value)).length;
    },
  };
}

const ledger = { userIds: ["user-a", "user-b"], gameIds: ["812345678"] };

describe("cleanUp: verified by counting leftovers", () => {
  it("passes when users, their rows and the shared snapshot rows are gone", async () => {
    const report = await cleanUp(fakeDatabase(), ledger);
    assert.equal(report.ok, true);
    assert.equal(report.deletedUsers, 2);
    assert.deepEqual(report.remaining, []);
  });

  it("simulated failure: a user left behind fails the run and is named by id", async () => {
    const report = await cleanUp(fakeDatabase(), ledger, { skipFirstUser: true });
    assert.equal(report.ok, false);
    assert.ok(report.remaining.includes("auth user user-a"));
    assert.ok(report.remaining.some((line: string) => line.includes("wishlist_items")));
  });

  it("simulated failure: shared snapshot rows left behind fail the run", async () => {
    const report = await cleanUp(fakeDatabase(), ledger, { skipSnapshots: true });
    assert.equal(report.ok, false);
    assert.deepEqual(report.remaining, ["1 price_snapshots row(s) for game ids 812345678"]);
  });

  it("a delete error is reported even if a later count looks clean", async () => {
    const db = fakeDatabase();
    const report = await cleanUp({ ...db, deleteSnapshots: async () => "permission denied" }, { userIds: [], gameIds: [] });
    assert.equal(report.ok, true); // nothing was attempted for an empty ledger
    const failing = await cleanUp({ ...db, deleteUser: async () => "network error" }, ledger);
    assert.equal(failing.ok, false);
    assert.ok(failing.errors.some((e: string) => e.includes("network error")));
  });
});
