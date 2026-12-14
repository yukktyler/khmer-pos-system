-- Read-only RLS audit. Run this in Supabase SQL Editor before production deployment.
-- It reports enabled RLS and existing policies; it does not modify policies.
select
  n.nspname as schema_name,
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as force_rls
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relname in (
    'profiles','user_branches','branches','products','branch_inventory',
    'sales','sale_items','stock_movements','activity_logs'
  )
order by c.relname;

select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'profiles','user_branches','branches','products','branch_inventory',
    'sales','sale_items','stock_movements','activity_logs'
  )
order by tablename, policyname;
