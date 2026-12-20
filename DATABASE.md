# Database (Supabase Postgres)

Source of truth: the SQL files in `supabase/migrations/`, applied in file-name order.

| File | Creates |
|---|---|
| `20261220120000_create_profiles.sql` | `profiles` table, RLS policies, sign-up trigger |
| `20261220120100_create_wishlist_items.sql` | `wishlist_items` table, RLS policies |
| `20261220120200_create_price_snapshots.sql` | `price_snapshots` table, RLS policy |

## Security model: two layers

1. **GRANT** (table/column privileges) decides which *operations* a database role may attempt.
2. **Row Level Security (RLS)** policies decide which *rows* the allowed operations may touch.

The API uses three roles:
- `anon`: a visitor who is not logged in (publishable key, no session).
- `authenticated`: a logged-in user (publishable key + the user's JWT). `auth.uid()` returns that user's id from the JWT.
- `service_role`: our server with the secret key. It **bypasses RLS** and is used only to write `price_snapshots`.

By default Supabase grants `anon` and `authenticated` all privileges on new tables in `public`. Each migration therefore first runs `revoke all … from anon, authenticated` and then grants back only what is needed. RLS is enabled on every table.

## Tables

### `profiles`
| Column | Type | Rules |
|---|---|---|
| `id` | uuid PK | = `auth.users.id`, deleted together with the auth user (`on delete cascade`) |
| `display_name` | text, nullable | 1–50 characters |
| `created_at` | timestamptz | default `now()` |

- **Grants:** `authenticated`: `select`, and `update` on the `display_name` column only. `anon`: nothing.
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
| `thumb` | text, nullable | must start with `https://` |
| `target_price` | numeric(8,2), nullable | ≥ 0 |
| `created_at` | timestamptz | default `now()` |
| | | `unique (user_id, game_id)`: a game appears once per user. This index also serves "all items of one user". |

- **Grants:** `authenticated`: `select`, `insert`, `delete`, and `update` on `target_price` only. `anon`: nothing.
- **Policies:** select/insert/update/delete only where `user_id = auth.uid()`. Update and insert also have `with check`, so a row can never be created for, or moved to, another user.
- **Size limit:** trigger `wishlist_items_limit` (function `enforce_wishlist_limit`) refuses the 51st row of a user with `check_violation` and the message `wishlist_limit`. It is in the database because logged-in users can call the Data API directly with their own token and skip the app. An advisory lock per user stops two parallel inserts from both passing the count. It is `security definer` so it counts all of the user's rows, and `execute` is revoked from client roles.
- **Who writes:** the Server Actions in `app/wishlist/actions.ts`, using the user's own session (publishable key + cookie), so the policies above apply. The title and cover are looked up from CheapShark on the server, not taken from the form.

### `price_snapshots`
| Column | Type | Rules |
|---|---|---|
| `id` | bigint identity PK | |
| `game_id` | text | same regex as above |
| `best_price` | numeric(8,2) | ≥ 0 |
| `store_id` | text | CheapShark store id, 1–4 digits |
| `captured_at` | timestamptz | default `now()` |
| `captured_on` | date | **generated** from `captured_at` (UTC day), so the two cannot disagree |
| | | `unique (game_id, captured_on)`: max one observation per game per day |

- **Grants:** `anon`, `authenticated`: `select` only. `service_role`: `select`, `insert`.
- **Policies:** anyone may read (prices are public). There are no write policies, so no client can write.

## Price history: data collection strategy

- **Source:** the game page (`app/game/[id]/page.tsx`) calls `recordPriceSnapshot()` (`lib/priceHistory.ts`) through Next.js `after()`, i.e. after the page has been sent. It stores the best current price and its store, exactly as received from CheapShark.
- **Real observations only.** CheapShark has no price-history API, so history starts on the day collection goes live. Nothing is backfilled, interpolated or generated. Charts must say "collected since <first date>".
- **Frequency:** one row per game per UTC day. The first observation of the day is kept (`on conflict do nothing`). Repeated views cannot flood the table, and the table grows by at most (number of viewed games) rows per day.
- **Freshness caveat:** CheapShark responses are cached for 10 minutes, so an observation may be up to 10 minutes older than `captured_at`.
- **Coverage caveat:** only games that someone views get recorded. Wishlist games could later be recorded on a schedule (e.g. a daily Vercel Cron job); that is not built yet.
- **Why the secret key:** if clients could insert, anyone with the public key could write fake prices. Only the server, after fetching from CheapShark, writes. If `SUPABASE_SECRET_KEY` is not set, collection is simply off.

## Verifying the policies

`supabase/tests/rls_check.sql` creates two users (Alice and Bob) inside a transaction, acts as each of them and as an anonymous visitor, and checks 15 rules (isolation, the 50-item limit, column grants, constraints, write protection of price history). It ends with `ROLLBACK`, so nothing is saved.

- **Supabase:** Dashboard → SQL Editor → paste the file → Run. Success means no error. Any broken rule stops the script with a message starting with `FAIL`.
- **Results so far:** see `TESTING.md`.

## Setting up a Supabase project (manual steps)

See "Supabase setup" in `TESTING.md` for the exact dashboard clicks; the database part is:
1. Dashboard → SQL Editor → New query → paste each migration file, in order → Run.
2. Paste `supabase/tests/rls_check.sql` → Run → expect no error.
3. Table Editor → check that the three tables show **RLS enabled**.
