/**
 * Removes everything the integration test created, then COUNTS what is left.
 * (Audit task M9: "count verified cleanup, including shared snapshot rows".)
 *
 * The test keeps a ledger of what it created: auth users (their profiles and
 * wishlist rows go with them: on delete cascade) and the game ids it used,
 * whose price_snapshots rows are shared data and must be deleted explicitly.
 * Cleanup is "done" only when a fresh count finds zero leftovers. Any leftover
 * is listed by id (never with keys or session values) and makes the run fail.
 *
 * The database calls go through a small adapter, so the same logic can be
 * tested offline with a fake (tests/integrationGuards.test.ts).
 */

/** Adapter over a supabase-js admin client (secret key, disposable project only). */
export function supabaseCleanupAdapter(admin) {
  return {
    async deleteUser(id) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error?.status === 404) return null; // already gone: that is the goal
      return error ? error.message : null;
    },
    async userExists(id) {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (error && error.status !== 404) throw new Error(`user lookup failed: ${error.message}`);
      return Boolean(data?.user);
    },
    async deleteSnapshots(gameIds) {
      const { error } = await admin.from("price_snapshots").delete().in("game_id", gameIds);
      return error ? error.message : null;
    },
    async countRows(table, column, values) {
      const { count, error } = await admin.from(table).select("*", { count: "exact", head: true }).in(column, values);
      if (error) throw new Error(`count on ${table} failed: ${error.message}`);
      return count ?? 0;
    },
  };
}

/**
 * @param adapter  see supabaseCleanupAdapter
 * @param ledger   { userIds: string[], gameIds: string[] }
 * @param options  { skipFirstUser?: boolean, skipSnapshots?: boolean } to SIMULATE
 *                 a failed cleanup (used to prove the run then fails)
 * @returns { ok: boolean, deletedUsers: number, remaining: string[], errors: string[] }
 */
export async function cleanUp(adapter, ledger, options = {}) {
  const errors = [];
  let deletedUsers = 0;

  for (const [index, id] of ledger.userIds.entries()) {
    if (options.skipFirstUser && index === 0) continue; // simulated failure
    const error = await adapter.deleteUser(id);
    if (error) errors.push(`delete user ${id}: ${error}`);
    else deletedUsers += 1;
  }

  if (ledger.gameIds.length > 0 && !options.skipSnapshots) {
    const error = await adapter.deleteSnapshots(ledger.gameIds);
    if (error) errors.push(`delete price_snapshots: ${error}`);
  }

  // Verify with fresh counts; do not trust the delete calls alone.
  const remaining = [];
  for (const id of ledger.userIds) {
    if (await adapter.userExists(id)) remaining.push(`auth user ${id}`);
  }
  if (ledger.userIds.length > 0) {
    const wishlist = await adapter.countRows("wishlist_items", "user_id", ledger.userIds);
    const profiles = await adapter.countRows("profiles", "id", ledger.userIds);
    if (wishlist > 0) remaining.push(`${wishlist} wishlist_items row(s) of test users`);
    if (profiles > 0) remaining.push(`${profiles} profiles row(s) of test users`);
  }
  if (ledger.gameIds.length > 0) {
    const snapshots = await adapter.countRows("price_snapshots", "game_id", ledger.gameIds);
    if (snapshots > 0) remaining.push(`${snapshots} price_snapshots row(s) for game ids ${ledger.gameIds.join(", ")}`);
  }

  return { ok: remaining.length === 0 && errors.length === 0, deletedUsers, remaining, errors };
}
