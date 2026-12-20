-- Row Level Security check for GameDeal.
--
-- What it proves: two different users cannot see or change each other's data,
-- anonymous visitors cannot read wishlists, and nobody except the server
-- (service_role) can write price history.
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
  delete from public.wishlist_items where title like 'Filler %';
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
end $$;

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

rollback;
