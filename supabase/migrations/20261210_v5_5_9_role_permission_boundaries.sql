-- YUKK POS V5.5.9 — role defaults and permission boundaries
-- Additive migration. Does not delete business or transaction data.

create or replace function public.has_permission(p_key text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  v_enabled boolean;
begin
  select role into v_role
  from public.profiles
  where id = auth.uid() and is_active = true;

  if v_role is null then
    return false;
  end if;

  if v_role = 'owner' then
    return true;
  end if;

  select enabled into v_enabled
  from public.user_permissions
  where user_id = auth.uid() and permission_key = p_key;

  if found then
    return coalesce(v_enabled, false);
  end if;

  -- Admins keep their established business-management defaults.
  if v_role = 'admin' then
    return p_key in (
      'dashboard.view','pos.use','products.view','products.manage',
      'inventory.view','inventory.adjust','inventory.transfer',
      'sales.view','reports.view','branches.manage','staff.manage',
      'settings.manage','finance.view'
    );
  end if;

  -- New Staff accounts start with operational access only.
  -- Inventory is view-only until Admin/Owner enables inventory.adjust.
  if v_role = 'cashier' then
    return p_key in ('dashboard.view','pos.use','products.view','inventory.view');
  end if;

  return false;
end;
$$;

create or replace function public.owner_set_user_permission(
  p_user_id uuid,
  p_permission_key text,
  p_enabled boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target_role text;
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'owner' and is_active = true
  ) then
    raise exception 'Owner access required';
  end if;

  select role into v_target_role
  from public.profiles
  where id = p_user_id and role in ('admin','cashier');

  if v_target_role is null then
    raise exception 'Target account not found';
  end if;

  if v_target_role = 'admin' and p_permission_key not in (
    'dashboard.view','pos.use','products.view','products.manage',
    'inventory.view','inventory.adjust','inventory.transfer',
    'sales.view','reports.view','branches.manage','staff.manage',
    'settings.manage','finance.view','finance.manage'
  ) then
    raise exception 'Unknown Admin permission';
  end if;

  if v_target_role = 'cashier' and p_permission_key not in (
    'dashboard.view','pos.use','products.view','inventory.view',
    'inventory.adjust','sales.view','reports.view'
  ) then
    raise exception 'This permission is not available to Staff';
  end if;

  insert into public.user_permissions(user_id,permission_key,enabled,updated_by)
  values(p_user_id,p_permission_key,p_enabled,auth.uid())
  on conflict(user_id,permission_key) do update
    set enabled=excluded.enabled,updated_at=now(),updated_by=auth.uid();
end;
$$;

create or replace function public.admin_set_staff_permission(
  p_user_id uuid,
  p_permission_key text,
  p_enabled boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_active = true
  ) then
    raise exception 'Active Admin access required';
  end if;

  if p_permission_key not in (
    'dashboard.view','pos.use','products.view','inventory.view',
    'inventory.adjust','sales.view','reports.view'
  ) then
    raise exception 'This permission is not available to Staff';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = p_user_id and role = 'cashier' and is_active = true
  ) then
    raise exception 'Staff account not found';
  end if;

  if not exists (
    select 1 from public.user_branches where user_id = p_user_id
  ) or exists (
    select 1
    from public.user_branches staff_branch
    where staff_branch.user_id = p_user_id
      and not exists (
        select 1
        from public.user_branches admin_branch
        where admin_branch.user_id = auth.uid()
          and admin_branch.branch_id = staff_branch.branch_id
      )
  ) then
    raise exception 'Staff is outside your managed branches';
  end if;

  insert into public.user_permissions(user_id,permission_key,enabled,updated_by)
  values(p_user_id,p_permission_key,p_enabled,auth.uid())
  on conflict(user_id,permission_key) do update
    set enabled=excluded.enabled,updated_at=now(),updated_by=auth.uid();
end;
$$;


-- Permission rows are visible only to their user, the Owner, or the
-- Admin who manages that Staff member. All changes must go through RPCs.
alter table public.user_permissions enable row level security;

drop policy if exists user_permissions_read on public.user_permissions;
drop policy if exists user_permissions_owner_write on public.user_permissions;
drop policy if exists user_permissions_read_tenant_scope on public.user_permissions;

create policy user_permissions_read_tenant_scope
on public.user_permissions for select to authenticated
using (
  user_id = auth.uid()
  or public.is_owner_user()
  or (
    public.is_active_admin_user()
    and public.admin_can_view_staff(user_id)
  )
);

revoke insert, update, delete on public.user_permissions from authenticated;
grant select on public.user_permissions to authenticated;

revoke all on function public.has_permission(text) from public;
revoke all on function public.owner_set_user_permission(uuid,text,boolean) from public;
revoke all on function public.admin_set_staff_permission(uuid,text,boolean) from public;
grant execute on function public.has_permission(text) to authenticated;
grant execute on function public.owner_set_user_permission(uuid,text,boolean) to authenticated;
grant execute on function public.admin_set_staff_permission(uuid,text,boolean) to authenticated;
