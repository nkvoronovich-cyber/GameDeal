-- Wishlist limit: safe retries and owner-only counting (audit task M7).
-- A forward migration: replaces the body of the trigger function from
-- 20261220120100_create_wishlist_items.sql. The trigger itself, the 50-game
-- limit and the per-user lock stay the same. CREATE OR REPLACE keeps the
-- function's existing grants (execute was revoked from all API roles).
--
-- What changes, in the order the function now runs:
--   1. Owner check first. The function is SECURITY DEFINER, so it can count
--      any list. It now refuses a row aimed at someone else's list BEFORE
--      counting, with the same error code as Row Level Security (42501).
--      Otherwise the answer ("full" or "not allowed") would reveal whether
--      another user's list is full. Since L2 clients cannot send user_id at
--      all; this is a second line of defence. Calls without a user identity
--      (auth.uid() is null: the server role, the dashboard) are not limited.
--   2. The per-user lock, unchanged: inserts for one user run one at a time,
--      so two parallel requests can never both see 49 rows.
--   3. New: a game that is already on the list is a retry, not a 51st game.
--      The function lets the insert continue, and the unique constraint
--      (user_id, game_id) then refuses it as "already there" (23505), which
--      the app treats as success. Before, a retry at 50 said "list full".
--   4. The count, unchanged: the 51st distinct game is refused.

create or replace function public.enforce_wishlist_limit()
returns trigger
language plpgsql
security definer          -- must count ALL of the user's rows, not only what RLS shows
set search_path = ''
as $$
begin
  -- 1. Only the caller's own list.
  if (select auth.uid()) is not null and new.user_id is distinct from (select auth.uid()) then
    raise exception 'wishlist_owner: a wishlist item can only be added to your own list'
      using errcode = 'insufficient_privilege';
  end if;

  -- 2. One insert per user at a time (held until the transaction ends).
  perform pg_advisory_xact_lock(hashtext(new.user_id::text));

  -- 3. Already on the list: leave the answer to the unique constraint.
  if exists (select 1 from public.wishlist_items
             where user_id = new.user_id and game_id = new.game_id) then
    return new;
  end if;

  -- 4. The limit.
  if (select count(*) from public.wishlist_items where user_id = new.user_id) >= 50 then
    raise exception 'wishlist_limit: a wishlist can hold at most 50 games'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
