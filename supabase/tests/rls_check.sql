-- Row Level Security check for GameDeal.
--
-- What it proves: two different users cannot see or change each other's data,
-- anonymous visitors cannot read wishlists, and nobody except the server
-- (service_role) can write price history. Since audit task L2 also: the
-- database alone sets a wishlist row's id, owner and time; cover URLs are
-- length-limited; and the server role can add price snapshots but not change
-- them or write users' data. Since M7: at 50 games a retry of an existing
-- game is "already there", and the limit trigger refuses other users' lists
-- the same way whether they are short or full. Needs all files in
-- supabase/migrations/.
--
-- How to run: in a DISPOSABLE Supabase project only (never the live one),
-- paste the whole file into Dashboard → SQL Editor → Run.
-- Everything happens inside one transaction that ends with ROLLBACK, so the
-- two test users and their data are never saved.
--
-- Safety guard (audit task M9): the script refuses to run unless the project
-- has been marked as disposable, once, with:
--     create schema if not exists gamedeal_disposable;
-- and unless every existing account is a test account. Run that line only in
-- the test project. The live project never gets it, so the script stops there
-- before inserting anything.
-- Expected result: "Success. No rows returned" and a list of PASS notices.
-- Any failed check stops the script with an error that starts with "FAIL".
--
-- How identities are simulated: Supabase's auth.uid() reads the user id from
-- the `request.jwt.claims` setting, which PostgREST fills from the user's JWT.
-- Here we set it by hand and switch to the same database role
-- (`authenticated`, `anon` or `service_role`) that the API would use.

begin;

-- ---------------------------------------------------------- guard (M9) ---
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'gamedeal_disposable') then
    raise exception 'REFUSED: this project is not marked as disposable (see the header). Nothing was written.';
  end if;
  if exists (select 1 from auth.users where email not like 'gamedeal-it-%@example.com') then
    raise exception 'REFUSED: this project has accounts that were not created by a test. Nothing was written.';
  end if;
end $$;

-- ---------------------------------------------------------------- setup ---
-- Runs as the database owner. Creating auth users fires the sign-up trigger.
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-4111-8111-111111111111', 'alice@example.test', '{"display_name": "Alice"}'),
  ('22222222-2222-4222-8222-222222222222', 'bob@example.test',   '{}');

do $$
begin
  if (select count(*) from public.profiles
      where id in ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')) <> 2 then
    raise exception 'FAIL 1: sign-up trigger did not create both profiles';
  end if;
  if (select display_name from public.profiles where id = '11111111-1111-4111-8111-111111111111') <> 'Alice' then
    raise exception 'FAIL 1: display_name from sign-up metadata was not saved';
  end if;
  raise notice 'PASS 1: sign-up trigger created a profile for each new user';
end $$;

-- ------------------------------------------------------------ as Alice ---
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}', true);

insert into public.wishlist_items (game_id, title, target_price) values ('612', 'LEGO Batman', 2.00);

do $$
begin
  if (select count(*) from public.profiles) <> 1 then
    raise exception 'FAIL 2: Alice can see profiles other than her own';
  end if;
  if (select count(*) from public.wishlist_items) <> 1 then
    raise exception 'FAIL 2: Alice cannot see exactly her one wishlist item';
  end if;
  if (select user_id from public.wishlist_items) <> '11111111-1111-4111-8111-111111111111' then
    raise exception 'FAIL 2: user_id was not filled from auth.uid()';
  end if;
  raise notice 'PASS 2: Alice sees only her own profile and wishlist; user_id defaults to her id';
end $$;

do $$
declare n int;
begin
  update public.profiles set display_name = 'Alice B.' where id = '11111111-1111-4111-8111-111111111111';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 3: Alice cannot update her own display name'; end if;
  update public.wishlist_items set target_price = 1.50 where game_id = '612';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 3: Alice cannot update her own target price'; end if;
  raise notice 'PASS 3: Alice can update her own profile and target price';
end $$;

do $$
begin
  begin
    update public.wishlist_items set target_price = -5 where game_id = '612';
    raise exception 'FAIL 4: a negative target price was accepted';
  exception when check_violation then
    raise notice 'PASS 4: negative target price rejected by CHECK constraint';
  end;
  begin
    update public.wishlist_items set title = 'Hacked' where game_id = '612';
    raise exception 'FAIL 4: title column should not be updatable';
  exception when insufficient_privilege then
    raise notice 'PASS 4: only target_price is updatable (column-level GRANT)';
  end;
end $$;

do $$
begin
  -- Alice already has 1 item; 49 more fill the wishlist to the limit of 50.
  insert into public.wishlist_items (game_id, title)
  select (1000 + n)::text, 'Filler ' || n from generate_series(1, 49) as n;
  begin
    insert into public.wishlist_items (game_id, title) values ('2000', 'One too many');
    raise exception 'FAIL 4b: a 51st wishlist item was accepted';
  exception when check_violation then
    raise notice 'PASS 4b: wishlist limit of 50 games enforced by the database';
  end;
  -- Audit task M7: at 50, adding a game that is ALREADY on the list is a
  -- retry, not a 51st game. The database must answer "already there"
  -- (unique_violation), which the app treats as a harmless no-op.
  begin
    insert into public.wishlist_items (game_id, title) values ('612', 'LEGO Batman');
    raise exception 'FAIL 12: re-adding an existing game was accepted twice';
  exception
    when unique_violation then
      if (select target_price from public.wishlist_items where game_id = '612') <> 1.50 then
        raise exception 'FAIL 12: the retry changed the existing target price';
      end if;
      raise notice 'PASS 12: at 50, re-adding an existing game is "already on the list" and keeps its target';
    when check_violation then
      raise exception 'FAIL 12: re-adding an existing game at 50 was reported as "wishlist full"';
  end;
  delete from public.wishlist_items where title like 'Filler %';
end $$;

-- Audit task L2: the database, not the client, decides owner, id and time.
do $$
declare r record;
begin
  insert into public.wishlist_items (game_id, title) values ('614', 'Defaults check')
  returning id, user_id, created_at into r;
  if r.id is null or r.user_id <> '11111111-1111-4111-8111-111111111111' or r.created_at <> now() then
    raise exception 'FAIL 9: an ordinary insert did not get a database-assigned id, owner and time';
  end if;
  delete from public.wishlist_items where game_id = '614';

  begin
    insert into public.wishlist_items (id, game_id, title) values (gen_random_uuid(), '615', 'Own id');
    raise exception 'FAIL 9: a client chose its own row id';
  exception when insufficient_privilege then null;
  end;
  begin
    -- Her own id: RLS would allow it, the column grant must still refuse it.
    insert into public.wishlist_items (user_id, game_id, title)
    values ('11111111-1111-4111-8111-111111111111', '616', 'Own user_id');
    raise exception 'FAIL 9: a client sent user_id itself';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.wishlist_items (created_at, game_id, title) values ('2000-01-01', '617', 'Backdated');
    raise exception 'FAIL 9: a client backdated created_at';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS 9: inserts get id, owner and time from the database; explicit values are refused';

  begin
    insert into public.wishlist_items (game_id, title, thumb) values ('618', 'Long cover', 'https://' || repeat('a', 600));
    raise exception 'FAIL 10: a 600-character cover URL was accepted';
  exception when check_violation then
    raise notice 'PASS 10: cover URLs are limited to 500 characters (untrusted client data)';
  end;
  begin
    update public.profiles set created_at = now() where id = '11111111-1111-4111-8111-111111111111';
    raise exception 'FAIL 10: profiles.created_at should not be updatable';
  exception when insufficient_privilege then
    raise notice 'PASS 10: only display_name is updatable in profiles';
  end;
end $$;

-- -------------------------------------------------------------- as Bob ---
select set_config('request.jwt.claims', '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}', true);

do $$
declare n int;
begin
  if (select count(*) from public.wishlist_items) <> 0 then
    raise exception 'FAIL 5: Bob can see Alice''s wishlist';
  end if;
  if exists (select 1 from public.profiles where id = '11111111-1111-4111-8111-111111111111') then
    raise exception 'FAIL 5: Bob can see Alice''s profile';
  end if;

  update public.wishlist_items set target_price = 0 where user_id = '11111111-1111-4111-8111-111111111111';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 5: Bob changed Alice''s wishlist item'; end if;

  delete from public.wishlist_items where user_id = '11111111-1111-4111-8111-111111111111';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 5: Bob deleted Alice''s wishlist item'; end if;

  update public.profiles set display_name = 'Bob was here' where id = '11111111-1111-4111-8111-111111111111';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 5: Bob changed Alice''s profile'; end if;

  raise notice 'PASS 5: Bob cannot read, update or delete Alice''s rows';
end $$;

do $$
begin
  begin
    insert into public.wishlist_items (user_id, game_id, title)
    values ('11111111-1111-4111-8111-111111111111', '613', 'Planted by Bob');
    raise exception 'FAIL 6: Bob inserted a row into Alice''s wishlist';
  exception when insufficient_privilege then
    raise notice 'PASS 6: Bob cannot insert rows owned by Alice (RLS WITH CHECK)';
  end;
  begin
    insert into public.price_snapshots (game_id, best_price, store_id) values ('612', 0.01, '1');
    raise exception 'FAIL 6: a logged-in user wrote a fake price snapshot';
  exception when insufficient_privilege then
    raise notice 'PASS 6: logged-in users cannot write price history';
  end;
  begin
    insert into public.profiles (id) values (gen_random_uuid());
    raise exception 'FAIL 6: a user created a profile row directly';
  exception when insufficient_privilege then
    raise notice 'PASS 6: users cannot create profiles directly';
  end;
  begin
    update public.price_snapshots set best_price = 0 where game_id = '612';
    raise exception 'FAIL 6: a logged-in user may update price history';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.price_snapshots where game_id = '612';
    raise exception 'FAIL 6: a logged-in user may delete price history';
  exception when insufficient_privilege then
    raise notice 'PASS 6: logged-in users cannot update or delete price history';
  end;
end $$;

-- Audit task M7: the limit trigger counts a list only for its owner.
-- Clients cannot send user_id at all since L2 (column grant), so this tests
-- the trigger itself: as the table owner (no grant or RLS in the way), with
-- Bob's identity, aimed at Alice's list, empty and full. Both must give the
-- same "not yours" answer, so nobody can learn whether a list is full.
reset role;
do $$
begin
  begin
    insert into public.wishlist_items (user_id, game_id, title)
    values ('11111111-1111-4111-8111-111111111111', '620', 'Bob aims at Alice (her list is short)');
    raise exception 'FAIL 13: the trigger let Bob add to Alice''s short list';
  exception when insufficient_privilege then null;
  end;

  -- Fill Alice's list to 50 as herself.
  perform set_config('request.jwt.claims', '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}', true);
  insert into public.wishlist_items (game_id, title)
  select (3000 + n)::text, 'Owner filler ' || n from generate_series(1, 49) as n;
  perform set_config('request.jwt.claims', '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}', true);

  begin
    insert into public.wishlist_items (user_id, game_id, title)
    values ('11111111-1111-4111-8111-111111111111', '621', 'Bob aims at Alice (her list is full)');
    raise exception 'FAIL 13: the trigger let Bob add to Alice''s full list';
  exception
    when insufficient_privilege then null;
    when check_violation then
      raise exception 'FAIL 13: Bob learned that Alice''s list is full (limit message instead of "not yours")';
  end;
  delete from public.wishlist_items where title like 'Owner filler %';
  raise notice 'PASS 13: the limit trigger refuses another user''s list the same way, short or full';
end $$;
set local role authenticated;

-- ------------------------------------------------- as anonymous visitor ---
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);

do $$
begin
  begin
    perform count(*) from public.wishlist_items;
    raise exception 'FAIL 7: anonymous visitors can query wishlists';
  exception when insufficient_privilege then
    raise notice 'PASS 7: anonymous visitors have no access to wishlists';
  end;
  begin
    perform count(*) from public.profiles;
    raise exception 'FAIL 7: anonymous visitors can query profiles';
  exception when insufficient_privilege then
    raise notice 'PASS 7: anonymous visitors have no access to profiles';
  end;
  begin
    insert into public.price_snapshots (game_id, best_price, store_id) values ('612', 0.01, '1');
    raise exception 'FAIL 7: an anonymous visitor wrote a fake price snapshot';
  exception when insufficient_privilege then
    raise notice 'PASS 7: anonymous visitors cannot write price history';
  end;
  begin
    update public.price_snapshots set best_price = 0 where game_id = '612';
    raise exception 'FAIL 7: an anonymous visitor may update price history';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.price_snapshots where game_id = '612';
    raise exception 'FAIL 7: an anonymous visitor may delete price history';
  exception when insufficient_privilege then
    raise notice 'PASS 7: anonymous visitors cannot update or delete price history';
  end;
  perform count(*) from public.price_snapshots;  -- must not raise
  raise notice 'PASS 7: anonymous visitors can read price history (public data)';
end $$;

-- ---------------------------------------------- as the server (secret key) ---
set local role service_role;

do $$
begin
  insert into public.price_snapshots (game_id, best_price, store_id) values ('999999998', 2.49, '15')
  on conflict (game_id, captured_on) do nothing;
  -- Second observation of the same game on the same day is ignored.
  insert into public.price_snapshots (game_id, best_price, store_id) values ('999999998', 2.99, '21')
  on conflict (game_id, captured_on) do nothing;

  if (select count(*) from public.price_snapshots where game_id = '999999998' and captured_on = (now() at time zone 'utc')::date) <> 1 then
    raise exception 'FAIL 8: expected exactly one snapshot per game per day';
  end if;
  if (select best_price from public.price_snapshots where game_id = '999999998' and captured_on = (now() at time zone 'utc')::date) <> 2.49 then
    raise exception 'FAIL 8: the first observation of the day should be kept';
  end if;
  raise notice 'PASS 8: server can write snapshots; max one per game per UTC day';
end $$;

-- Audit task L2: the secret key may only add price observations. It never
-- changes them and never writes users' data. (The test project's extra read
-- and delete rights from supabase/tests/disposable_setup.sql are not tested
-- here, so this file passes in both the test and a fresh project.)
do $$
begin
  begin
    update public.price_snapshots set best_price = 0 where game_id = '999999998';
    raise exception 'FAIL 11: the server role may change recorded prices';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.wishlist_items (user_id, game_id, title)
    values ('11111111-1111-4111-8111-111111111111', '619', 'Planted by the server');
    raise exception 'FAIL 11: the server role may write wishlists';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.wishlist_items set target_price = 0 where game_id = '612';
    raise exception 'FAIL 11: the server role may change wishlists';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set display_name = 'Server was here' where id = '11111111-1111-4111-8111-111111111111';
    raise exception 'FAIL 11: the server role may change profiles';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS 11: the server role can add snapshots but cannot change them or write user data';
end $$;

rollback;
