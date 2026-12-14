-- YUKK POS Staff & Role V2 — align Owner Admin permission RPC with the 24-option Admin UI.
-- Additive and non-destructive: existing user_permissions rows and business data are preserved.
create or replace function public.owner_set_user_permission(
  p_user_id uuid,
  p_permission_key text,
  p_enabled boolean
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_target_role text;
begin
  if not public.is_owner_user() then
    raise exception 'Owner access required';
  end if;

  select role into v_target_role
  from public.profiles
  where id = p_user_id and role = 'admin';

  if v_target_role is null then
    raise exception 'Owner can manage Admin accounts only; Staff belongs to its Admin';
  end if;

  if p_permission_key not in (
    'dashboard.view','pos.use','products.view','products.manage',
    'inventory.view','inventory.adjust','inventory.transfer',
    'sales.view','reports.view','branches.manage','staff.manage',
    'settings.manage','finance.view','finance.manage',
    'customers.view','customers.manage','suppliers.view','suppliers.manage',
    'purchases.view','purchases.manage','returns.view','returns.manage',
    'shifts.view','shifts.manage'
  ) then
    raise exception 'Unknown Admin permission';
  end if;

  insert into public.user_permissions(user_id,permission_key,enabled,updated_by)
  values(p_user_id,p_permission_key,p_enabled,auth.uid())
  on conflict(user_id,permission_key) do update
    set enabled=excluded.enabled,updated_at=now(),updated_by=auth.uid();
end;
$$;

revoke all on function public.owner_set_user_permission(uuid,text,boolean) from public;
grant execute on function public.owner_set_user_permission(uuid,text,boolean) to authenticated;
