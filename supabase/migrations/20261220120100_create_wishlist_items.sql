-- wishlist_items: games a user wants to track, with an optional target price.
-- Each user can see and change only their own rows (RLS), enforced by the
-- database itself, so even a bug in the app cannot leak another user's list.

create table public.wishlist_items (
  id           uuid primary key default gen_random_uuid(),
  -- Defaults to the logged-in user, so the app never has to send user_id.
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  game_id      text not null check (game_id ~ '^[1-9][0-9]{0,9}$'),   -- same rule as lib/validation.ts
  title        text not null check (char_length(title) between 1 and 200),
  thumb        text check (thumb is null or thumb ~ '^https://'),
  target_price numeric(8, 2) check (target_price is null or target_price >= 0),
  created_at   timestamptz not null default now(),
  -- A game can be on a user's wishlist only once. This unique index also
  -- serves "all items of one user" queries, because user_id is its first column.
  unique (user_id, game_id)
);

comment on table public.wishlist_items is 'Games on a user''s wishlist. Private to the owner via RLS.';

alter table public.wishlist_items enable row level security;

revoke all on table public.wishlist_items from anon, authenticated;
grant select, insert, delete on table public.wishlist_items to authenticated;
-- Only the target price can be edited after adding; game and title stay fixed.
grant update (target_price) on table public.wishlist_items to authenticated;
-- anon (not logged in) gets no rights at all on this table.

create policy "Users can read their own wishlist"
  on public.wishlist_items for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can add to their own wishlist"
  on public.wishlist_items for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own wishlist"
  on public.wishlist_items for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can remove from their own wishlist"
  on public.wishlist_items for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Size limit: at most 50 games per user.
-- It must live in the database, not only in the app: logged-in users can call
-- the Supabase Data API directly with their own token, skipping our Next.js
-- code. 50 also keeps the wishlist page at 2 CheapShark requests (25 ids each).
create function public.enforce_wishlist_limit()
returns trigger
language plpgsql
security definer          -- must count ALL of the user's rows, not only what RLS shows
set search_path = ''
as $$
begin
  -- Serialize concurrent inserts for the same user, so two parallel requests
  -- cannot both see 49 rows and end up with 51.
  perform pg_advisory_xact_lock(hashtext(new.user_id::text));
  if (select count(*) from public.wishlist_items where user_id = new.user_id) >= 50 then
    raise exception 'wishlist_limit: a wishlist can hold at most 50 games'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.enforce_wishlist_limit() from public, anon, authenticated;

create trigger wishlist_items_limit
  before insert on public.wishlist_items
  for each row execute function public.enforce_wishlist_limit();
