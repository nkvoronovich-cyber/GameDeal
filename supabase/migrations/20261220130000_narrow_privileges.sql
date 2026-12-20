-- Narrow the database rights to what the app really uses (audit task L2).
-- A forward migration: the three earlier files stay unchanged.
--
-- 1. Logged-in users may insert only the four columns the app sends.
--    Before, INSERT covered every column, so a client calling the Data API
--    directly could pick its own row id or backdate created_at. Now the
--    database always assigns id, user_id (= auth.uid()) and created_at;
--    sending any of them is refused with "permission denied".
--
-- 2. The cover URL is client data (anyone with a session can insert rows
--    through the Data API, skipping our server's CheapShark lookup), so it
--    gets a length limit like the title already has. 500 characters is far
--    more than any real CheapShark thumbnail URL.
--
-- 3. The server role (secret key) keeps only what lib/priceHistory.ts needs:
--    read and add price snapshots. The earlier migrations never revoked
--    anything from service_role, so on projects with Supabase's older default
--    privileges it could also change prices and read, change or empty every
--    wishlist and profile. If the secret key ever leaks, it can now no longer
--    do that through the Data API. (The Auth admin API is a separate service
--    and is not affected; protecting the key itself is still essential.)
--    The trigger functions are only for their triggers; nobody calls them.
--
-- In the DISPOSABLE test project, re-run supabase/tests/disposable_setup.sql
-- after this file: step 3 also removes the test-only rights it grants.

-- 1. Column-level INSERT for logged-in users.
revoke insert on table public.wishlist_items from authenticated;
grant insert (game_id, title, thumb, target_price) on table public.wishlist_items to authenticated;

-- 2. Limit the size of client-supplied cover URLs.
alter table public.wishlist_items
  add constraint wishlist_items_thumb_length check (thumb is null or char_length(thumb) <= 500);

-- 3. The server role: snapshots only, read and add.
revoke all on table public.profiles, public.wishlist_items, public.price_snapshots from service_role;
grant select, insert on table public.price_snapshots to service_role;

revoke execute on function public.handle_new_user() from service_role;
revoke execute on function public.enforce_wishlist_limit() from service_role;
