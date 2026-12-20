-- Effective privileges report for GameDeal (audit task L2).
--
-- READ-ONLY: it only reads Postgres' system catalogs and changes nothing, so
-- it is safe to run in any project, the live one included.
-- How to run: Dashboard → SQL Editor → paste the whole file → Run.
--
-- It answers "what can each API role really do?", after defaults and role
-- inheritance are applied (has_table_privilege() includes both):
--   table      privileges on the whole table
--   column     extra rights on single columns (e.g. update display_name only)
--   rls        whether Row Level Security is switched on for the table
--   role       attributes that bypass the checks (BYPASSRLS, SUPERUSER) and
--              the roles each API role inherits rights from
--   function   who may call the two trigger functions directly
--   schema     who may use or create objects in the public schema
--   default    rights that NEW tables in public will get automatically
--   setting    the transaction isolation level, and any role or database
--              override of it (the wishlist limit relies on READ COMMITTED,
--              see DATABASE.md, audit task M7)
-- An empty "privileges" cell means: none.

with
api_roles(role) as (values ('anon'), ('authenticated'), ('service_role')),
app_tables(tbl) as (values ('profiles'), ('wishlist_items'), ('price_snapshots')),
table_privs(priv) as (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')),

table_level as (
  select 1 as sort, 'table' as kind, r.role, t.tbl as object,
         string_agg(p.priv, ', ' order by p.priv)
           filter (where has_table_privilege(r.role, 'public.' || t.tbl, p.priv)) as privileges
  from api_roles r cross join app_tables t cross join table_privs p
  group by r.role, t.tbl
),

column_level as (
  select 2 as sort, 'column' as kind, r.role, c.table_name || '.' || c.column_name as object,
         string_agg(p.priv, ', ' order by p.priv) as privileges
  from api_roles r
  cross join information_schema.columns c
  cross join (values ('SELECT'), ('INSERT'), ('UPDATE')) as p(priv)
  where c.table_schema = 'public'
    and c.table_name in (select tbl from app_tables)
    and has_column_privilege(r.role, format('public.%I', c.table_name), c.column_name, p.priv)
    and not has_table_privilege(r.role, format('public.%I', c.table_name), p.priv)
  group by r.role, c.table_name, c.column_name
),

rls as (
  select 3 as sort, 'rls' as kind, null as role, relname::text as object,
         case when relrowsecurity then 'enabled' else 'DISABLED' end
           || case when relforcerowsecurity then ', forced' else '' end as privileges
  from pg_class
  where relnamespace = 'public'::regnamespace and relname in (select tbl from app_tables)
),

role_info as (
  select 4 as sort, 'role' as kind, r.rolname::text as role, 'attributes / member of' as object,
         concat_ws(', ',
           case when r.rolbypassrls then 'BYPASSRLS' end,
           case when r.rolsuper then 'SUPERUSER' end,
           case when not r.rolinherit then 'NOINHERIT' end,
           (select 'member of: ' || string_agg(g.rolname, ', ' order by g.rolname)
              from pg_auth_members m join pg_roles g on g.oid = m.roleid
             where m.member = r.oid)) as privileges
  from pg_roles r
  where r.rolname in (select role from api_roles)
),

function_level as (
  select 5 as sort, 'function' as kind, r.role, f.fn as object,
         case when has_function_privilege(r.role, 'public.' || f.fn || '()', 'EXECUTE') then 'EXECUTE' end as privileges
  from api_roles r
  cross join (values ('handle_new_user'), ('enforce_wishlist_limit')) as f(fn)
),

schema_level as (
  select 6 as sort, 'schema' as kind, r.role, 'public' as object,
         concat_ws(', ',
           case when has_schema_privilege(r.role, 'public', 'USAGE') then 'USAGE' end,
           case when has_schema_privilege(r.role, 'public', 'CREATE') then 'CREATE' end) as privileges
  from api_roles r
),

default_level as (
  select 7 as sort, 'default' as kind,
         case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end as role,
         'new tables created by ' || pg_get_userbyid(d.defaclrole) as object,
         string_agg(a.privilege_type, ', ' order by a.privilege_type) as privileges
  from pg_default_acl d
  cross join lateral aclexplode(d.defaclacl) as a
  where d.defaclobjtype = 'r'
    and (d.defaclnamespace = 0 or d.defaclnamespace = 'public'::regnamespace)
    and (a.grantee = 0 or pg_get_userbyid(a.grantee) in (select role from api_roles))
  group by a.grantee, d.defaclrole
),

setting_level as (
  select 8 as sort, 'setting' as kind, null::text as role,
         'default_transaction_isolation (server setting)' as object,
         (select reset_val from pg_settings where name = 'default_transaction_isolation') as privileges
  union all
  select 8, 'setting', coalesce(r.rolname::text, 'every role'),
         'default_transaction_isolation override'
           || case when s.setdatabase = 0 then '' else ' in database ' || (select datname from pg_database where oid = s.setdatabase) end,
         split_part(cfg, '=', 2)
  from pg_db_role_setting s
  left join pg_roles r on r.oid = s.setrole
  cross join lateral unnest(s.setconfig) as cfg
  where cfg like 'default_transaction_isolation=%'
)

select kind, role, object, coalesce(privileges, '') as privileges
from (
  select * from table_level
  union all select * from column_level
  union all select * from rls
  union all select * from role_info
  union all select * from function_level
  union all select * from schema_level
  union all select * from default_level
  union all select * from setting_level
) report
order by sort, role nulls first, object;
