-- Setup for the DISPOSABLE test project only. Never run this in the live project.
-- (Audit task M9.) Run it in the test project's SQL Editor after the files in
-- supabase/migrations/, and again after any later migration that revokes
-- rights (20261220130000_narrow_privileges.sql removes these, audit L2).
-- Safe to run more than once.
--
-- 1. The marker that lets supabase/tests/rls_check.sql run here.
create schema if not exists gamedeal_disposable;

-- 2. Rights the integration test needs for checking and cleaning up.
-- Newer Supabase projects give service_role (the secret key) no automatic
-- rights on new tables, only what the migrations grant: on price_snapshots
-- select + insert, which is all the APP needs. The TEST additionally counts
-- leftover wishlist/profile rows and deletes its own price_snapshots rows.
-- These grants stay out of the migrations so the live schema is unchanged.
grant select on table public.profiles, public.wishlist_items to service_role;
grant delete on table public.price_snapshots to service_role;
