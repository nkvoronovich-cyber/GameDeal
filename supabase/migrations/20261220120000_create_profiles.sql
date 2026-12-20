-- profiles: one row per registered user, holding public-facing profile data.
--
-- Security model (two layers, both required):
--   1. GRANT  decides which SQL operations a role may attempt at all.
--   2. RLS    decides which rows those operations may touch.
-- Supabase gives anon/authenticated ALL privileges on new public tables by
-- default, so we revoke everything first and grant back only what is needed.

create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) between 1 and 50),
  created_at   timestamptz not null default now()
);

comment on table public.profiles is 'Public profile data for each auth user. Rows are created by the on_auth_user_created trigger.';

alter table public.profiles enable row level security;

revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
-- Column-level grant: users may change their display name, never id or created_at.
grant update (display_name) on table public.profiles to authenticated;

-- `(select auth.uid())` instead of `auth.uid()` lets Postgres evaluate the
-- function once per query instead of once per row (Supabase performance advice).
create policy "Users can read their own profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- No insert/delete policies: a profile is created automatically at sign-up
-- (trigger below) and removed automatically when the auth user is deleted
-- (on delete cascade). Clients therefore cannot create fake profiles.

create function public.handle_new_user()
returns trigger
language plpgsql
security definer          -- runs with the owner's rights, so it can insert despite RLS
set search_path = ''      -- prevents search_path hijacking in a security definer function
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    nullif(left(trim(new.raw_user_meta_data ->> 'display_name'), 50), '')
  );
  return new;
end;
$$;

-- The function is only for the trigger; it must not be callable through the API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
