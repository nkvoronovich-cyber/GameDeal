# Database (Supabase Postgres)

Source of truth: the SQL files in `supabase/migrations/`, applied in file-name order.

| File | Creates |
|---|---|
| `20261220120000_create_profiles.sql` | `profiles` table, RLS policies, sign-up trigger |
| `20261220120100_create_wishlist_items.sql` | `wishlist_items` table, RLS policies |
| `20261220120200_create_price_snapshots.sql` | `price_snapshots` table, RLS policy |
| `20261220130000_narrow_privileges.sql` | Audit L2: column-level insert for wishlists, cover URL length limit, server role limited to snapshots |
| `20261220140000_wishlist_limit_retry_safe.sql` | Audit M7: the limit trigger checks the owner first and treats a game already on the list as a retry |

## Security model: two layers

1. **GRANT** (table/column privileges) decides which *operations* a database role may attempt.
2. **Row Level Security (RLS)** policies decide which *rows* the allowed operations may touch.

The API uses three roles:
- `anon`: a visitor who is not logged in (publishable key, no session).
- `authenticated`: a logged-in user (publishable key + the user's JWT). `auth.uid()` returns that user's id from the JWT.
- `service_role`: our server with the secret key. It **bypasses RLS** and is used only to write `price_snapshots`.

Older Supabase projects grant `anon`, `authenticated` and `service_role` all privileges on new tables in `public` ("default privileges"); newer projects grant less. The migrations therefore never rely on the defaults: each table first gets `revoke all … from anon, authenticated` (and, since L2, `from service_role`), then only what is needed is granted back. RLS is enabled on every table.

### Effective rights (audit task L2)

What each API role can really do after all four migrations, defaults and role inheritance included. Measured two ways: `supabase/tests/privileges_report.sql` (read-only catalog query, safe in any project) and the integration check L2a, which asks the hosted database through the Data API.

| Role | `profiles` | `wishlist_items` | `price_snapshots` |
|---|---|---|---|
| `anon` (not logged in) | nothing | nothing | select |
| `authenticated` (logged in) | select own row; update `display_name` only | select / delete own rows; insert only `game_id, title, thumb, target_price`; update `target_price` only | select |
| `service_role` (our server, secret key) | nothing | nothing | select, insert |

- **Assigned by the database, refused from clients:** a wishlist row's `id` (`gen_random_uuid()`), `user_id` (`auth.uid()`) and `created_at` (`now()`). Sending any of them is `permission denied`, even a user's own id.
- **Client data is untrusted.** Anyone with a session can insert wishlist rows through the Data API without our server, so `title` (1–200 characters), `thumb` (`https://`, at most 500 characters) and `game_id` (digits) are limited by the database. The values are shown only to their owner (RLS), as escaped text and an image URL, and are never copied into the shared `price_snapshots`: prices always come from CheapShark on the server.
- **Separate sources.** Wishlists (private, written by users) and price snapshots (public, written only by the server) share no write path: no client role can write snapshots, and the server role cannot write wishlists or profiles.
- **Broader rights that remain, and why:** `service_role` has `BYPASSRLS` (a Supabase built-in; harmless now that it has no rights on user tables). The secret key also works with the Auth admin API (list and delete users), which grants do not control; that is why the key must stay server-only. In the **test project only**, `supabase/tests/disposable_setup.sql` adds `select` on `profiles` and `wishlist_items` and `delete` on `price_snapshots` for `service_role`, which the integration test needs for checking and cleanup.
- **Not changed:** the projects' default privileges for future tables. The report lists them (`kind = default`); every new table must start with its own `revoke all` as these migrations do.

## Tables

### `profiles`
| Column | Type | Rules |
|---|---|---|
| `id` | uuid PK | = `auth.users.id`, deleted together with the auth user (`on delete cascade`) |
| `display_name` | text, nullable | 1–50 characters |
| `created_at` | timestamptz | default `now()` |

- **Grants:** `authenticated`: `select`, and `update` on the `display_name` column only. `anon`, `service_role`: nothing (L2).
- **Policies:** a user may select and update only the row where `id = auth.uid()`.
- **Trigger `on_auth_user_created`:** after a new row in `auth.users`, the function `handle_new_user()` inserts the profile, copying `display_name` from the sign-up metadata. It is `security definer` with an empty `search_path`, and nobody may call it through the API.
- **No insert/delete for clients:** a profile can only appear through sign-up and disappear through account deletion.

### `wishlist_items`
| Column | Type | Rules |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `user_id` | uuid | default `auth.uid()`, FK → `auth.users` (cascade) |
| `game_id` | text | CheapShark id, regex `^[1-9][0-9]{0,9}$` (same rule as `lib/validation.ts`) |
| `title` | text | 1–200 characters |
| `thumb` | text, nullable | must start with `https://`; at most 500 characters (L2) |
| `target_price` | numeric(8,2), nullable | ≥ 0 |
| `created_at` | timestamptz | default `now()` |
| | | `unique (user_id, game_id)`: a game appears once per user. This index also serves "all items of one user". |

- **Grants:** `authenticated`: `select`, `delete`, `insert` on `game_id, title, thumb, target_price` only (L2), and `update` on `target_price` only. `anon`, `service_role`: nothing.
- **Policies:** select/insert/update/delete only where `user_id = auth.uid()`. Update and insert also have `with check`, so a row can never be created for, or moved to, another user.
- **Size limit:** trigger `wishlist_items_limit` (function `enforce_wishlist_limit`) refuses the 51st distinct game of a user with `check_violation` and the message `wishlist_limit`. It is in the database because logged-in users can call the Data API directly with their own token and skip the app. It is `security definer` so it counts all of the user's rows, and `execute` is revoked from every API role. Since M7 it runs in this order:
  1. **Owner first:** a row aimed at another user's list is refused with `42501` before anything is counted, so the answer never reveals whether someone else's list is full. (Since L2 clients cannot send `user_id` at all; this is a second line of defence.)
  2. **One insert per user at a time:** `pg_advisory_xact_lock` on the user id, held until the transaction ends. A second parallel insert waits, then counts again with a fresh view of the committed rows.
  3. **Retries are not new games:** if the game is already on the list, the trigger lets the insert continue and the unique constraint answers `23505` ("already there"), which the app shows as "Already on your wishlist." The existing row, including its target price, is unchanged. Before M7 a retry on a full list said "full".
  4. **The count:** 50 or more rows → `wishlist_limit`.
- **Isolation level:** the lock-then-count design is correct under **READ COMMITTED**, PostgreSQL's and PostgREST's default, because each statement inside the function sees rows committed before it started, including those of the transaction it waited for. Under REPEATABLE READ the count would use the snapshot from the start of the transaction and two parallel inserts could reach 51. `supabase/tests/privileges_report.sql` shows the server setting and any role or database override (`kind = setting`); there must be none.
- **Who writes:** the Server Actions in `app/wishlist/actions.ts`, using the user's own session (publishable key + cookie), so the policies above apply. The title and cover are looked up from CheapShark on the server, not taken from the form.

### `price_snapshots`
| Column | Type | Rules |
|---|---|---|
| `id` | bigint identity PK | |
| `game_id` | text | same regex as above |
| `best_price` | numeric(8,2) | ≥ 0 |
| `store_id` | text | CheapShark store id, 1–4 digits |
| `captured_at` | timestamptz | when CheapShark **reported** the price; the server sends it explicitly (audit H2). The `now()` default is only a fallback and was used by rows written before H2 |
| `captured_on` | date | **generated** from `captured_at` (UTC day), so the two cannot disagree |
| | | `unique (game_id, captured_on)`: max one observation per game per day |

- **Grants:** `anon`, `authenticated`: `select` only. `service_role`: `select`, `insert` only; since L2 everything else is revoked explicitly, so older projects whose defaults granted more end up the same. (The integration test's extra rights come from `supabase/tests/disposable_setup.sql`, test project only.)
- **Policies:** anyone may read (prices are public). There are no write policies, so no client can write.

## Price history: data collection strategy

- **Source:** the game page (`app/game/[id]/page.tsx`) calls `recordPriceSnapshot()` (`lib/priceHistory.ts`) through Next.js `after()`, i.e. after the page has been sent. It stores the best current price and its store, exactly as received from CheapShark.
- **Real observations only.** CheapShark has no price-history API, so history starts on the day collection goes live. Nothing is backfilled, interpolated or generated. Charts must say "collected since <first date>".
- **Frequency:** one row per game per UTC day. The first observation of the day is kept (`on conflict do nothing`). Repeated views cannot flood the table, and the table grows by at most (number of viewed games) rows per day.
- **Dated by observation (audit H2).** `lib/cheapshark.ts` stamps `observedAt` inside the cached function when a fresh answer arrives, so it is stored with the cached data: every cache hit returns the original time, and a failed refresh never produces a newer one. The page shows it ("Prices checked …") and the write stores it as `captured_at`; the database derives `captured_on` from it. A price fetched at 23:59 UTC and written at 00:01 therefore belongs to the earlier day and cannot take the next day's slot.
- **Maximum age for writes: 15 minutes** (`lib/snapshotPolicy.ts`), separate from the cache settings (fresh 10 minutes, served stale for up to 1 hour while refreshing). Older, future-dated (more than 1 minute ahead) and invalid timestamps are skipped and logged, not stored.
- **Races:** two writes for the same game and day leave exactly one row, the first committed; later writes for that day are ignored and never change it.
- **Failures:** if Supabase is not configured or the insert fails, the game page still works; the write happens after the response and failures are only logged.
- **Rows written before H2 (uncertain timing, kept as they are).** Their `captured_at` is the time of the database write (default `now()`), which can be later than the real observation by the age of the cached data (normally ≤ 10 minutes, at most about 1 hour). Read-only check of the live project on 2026-12-20 (public key, what any visitor can read): **4 rows**, all on 2026-12-20 between 09:53 and 10:32 UTC (games 612, 340618, 332562, 342756), **none with a $0 price**. Because all four are hours away from midnight, their UTC day is certainly right; only the minute is uncertain. The row for game 612 was written by the old integration test (before M9 moved tests to a disposable project) through the normal app path; it is a genuine CheapShark price of that moment. Nothing was backfilled, changed or deleted; whether to keep these four rows is the owner's decision.
- **Coverage caveat:** only games that someone views get recorded. Wishlist games could later be recorded on a schedule (e.g. a daily Vercel Cron job); that is not built yet.
- **Why the secret key:** if clients could insert, anyone with the public key could write fake prices. Only the server, after fetching from CheapShark, writes. If `SUPABASE_SECRET_KEY` is not set, collection is simply off.

## Verifying the policies

`supabase/tests/rls_check.sql` creates two users (Alice and Bob) inside a transaction, acts as each of them and as an anonymous visitor, and checks its numbered rules (isolation, the 50-item limit, column grants, constraints, write protection of price history, and since L2 database-assigned owner/id/time, the cover length limit and the server role's limits). It ends with `ROLLBACK`, so nothing is saved.

- **Supabase:** Dashboard → SQL Editor → paste the file → Run. Success means no error. Any broken rule stops the script with a message starting with `FAIL`.
- **Results so far:** see `TESTING.md`.

## Setting up a Supabase project (manual steps)

See "Supabase setup" in `TESTING.md` for the exact dashboard clicks; the database part is:
1. Dashboard → SQL Editor → New query → paste each migration file, in order → Run.
2. Test project only: paste `supabase/tests/disposable_setup.sql` → Run (again after any later migration that revokes rights, such as L2's).
3. Test project only: paste `supabase/tests/rls_check.sql` → Run → expect no error. (In the live project it refuses to start, by design.)
4. Any project: paste `supabase/tests/privileges_report.sql` → Run (read-only) → compare with the table "Effective rights" above.
5. Table Editor → check that the three tables show **RLS enabled**.

## Applying the L2 migration to the live project (done 2026-12-20, together with M7)

**Status:** the owner applied L2 and then M7 to the live project on 2026-12-20 in the SQL Editor (pre-check: 0 covers over 500 characters). Short rights check, run before and after:

```sql
select
  has_table_privilege('service_role', 'public.wishlist_items', 'select')            as server_reads_wishlists,
  has_table_privilege('service_role', 'public.price_snapshots', 'insert')           as server_adds_snapshots,
  has_table_privilege('authenticated', 'public.wishlist_items', 'insert')           as user_inserts_any_column,
  has_column_privilege('authenticated', 'public.wishlist_items', 'game_id', 'insert') as user_inserts_game_id,
  has_column_privilege('authenticated', 'public.wishlist_items', 'user_id', 'insert') as user_sets_owner,
  (select prosrc like '%wishlist_owner%' from pg_proc where proname = 'enforce_wishlist_limit') as m7_applied;
```

| | server_reads_wishlists | server_adds_snapshots | user_inserts_any_column | user_inserts_game_id | user_sets_owner | m7_applied |
|---|---|---|---|---|---|---|
| Before | true | true | true | true | true | false |
| After | **false** | true | **false** | true | **false** | **true** |

The steps below are kept as the procedure for any other project.

Verified first in the disposable test project (TESTING.md §3.0.5). The app code works both before and after this migration (it already sends only the four allowed columns), so the order of deploying code and applying SQL does not matter.

1. **Before** (read-only): SQL Editor → paste `supabase/tests/privileges_report.sql` → Run. Keep the result (screenshot or CSV export) as the "before" evidence for the report.
2. **Pre-check** (read-only): run
   `select count(*) from public.wishlist_items where char_length(thumb) > 500;`
   Expect `0`. If it is not 0, stop: the new length rule would reject the migration (nothing is changed then, because the SQL Editor runs the file as one transaction).
3. **Apply:** paste `supabase/migrations/20261220130000_narrow_privileges.sql` → Run → expect no error.
4. **Do not** run `supabase/tests/disposable_setup.sql` here: it is for the test project only. `supabase/tests/rls_check.sql` refuses to run in the live project by design.
5. **After** (read-only): run `privileges_report.sql` again. Expected for `service_role`: `price_snapshots` = `INSERT, SELECT`; `profiles` and `wishlist_items` empty; no `EXECUTE` on the two functions. Expected for `authenticated`: `wishlist_items` table rights `DELETE, SELECT`, and column rights `INSERT` on `game_id, thumb, title, target_price` (`target_price` also `UPDATE`).
6. **Smoke test** in the app (`npm run dev` with `.env.local`): log in, add a game to the wishlist, set a target price, remove it; open a game page (the server still records today's price snapshot).

Rollback, if ever needed: a new forward migration that grants the removed rights back. Do not edit or delete applied migration files.

**Then the M7 migration** (`20261220140000_wishlist_limit_retry_safe.sql`), also verified in the test project first: paste → Run → expect no error. It only replaces the trigger function's body; no data or rights change. Smoke test: on a game already on your wishlist, adding it again (e.g. from a second tab) says "Already on your wishlist."
