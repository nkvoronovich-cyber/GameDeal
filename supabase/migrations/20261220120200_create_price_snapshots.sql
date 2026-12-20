-- price_snapshots: real price observations, used later for price-history charts.
--
-- Data collection strategy (see DATABASE.md):
--   * A row is written only by our Next.js server, right after it has received
--     the price from CheapShark (lib/priceHistory.ts). Nothing is backfilled,
--     estimated or generated: history starts on the day this goes live.
--   * At most one observation per game per UTC day (unique constraint below),
--     so repeated page views cannot flood the table.
--
-- Security model:
--   * Prices are public information, so anyone may READ.
--   * Nobody may WRITE through the public API (no insert/update/delete grants
--     or policies for anon/authenticated). Otherwise anyone holding the public
--     key could insert fake prices and poison the history.
--   * The server writes with the secret key (role service_role), which
--     bypasses RLS. That key exists only in server environment variables.

create table public.price_snapshots (
  id          bigint generated always as identity primary key,
  game_id     text not null check (game_id ~ '^[1-9][0-9]{0,9}$'),
  best_price  numeric(8, 2) not null check (best_price >= 0),
  store_id    text not null check (store_id ~ '^[0-9]{1,4}$'),
  captured_at timestamptz not null default now(),
  -- Calendar day (UTC) of the observation, derived from captured_at so the
  -- two can never disagree.
  captured_on date generated always as ((captured_at at time zone 'utc')::date) stored,
  unique (game_id, captured_on)
);

comment on table public.price_snapshots is 'Observed best price per game, max one row per game per UTC day. Written only by the server.';

alter table public.price_snapshots enable row level security;

revoke all on table public.price_snapshots from anon, authenticated;
grant select on table public.price_snapshots to anon, authenticated;
grant select, insert on table public.price_snapshots to service_role;

create policy "Anyone can read price snapshots"
  on public.price_snapshots for select
  to anon, authenticated
  using (true);

-- Price history for one game is always read by game_id and date.
-- The unique (game_id, captured_on) index above already covers that query.
