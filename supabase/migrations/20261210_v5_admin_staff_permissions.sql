-- YUKK POS v5 — Admin-managed Staff permissions
-- Admins may configure permissions only for cashier accounts within their assigned branches.
-- Owner retains global control through owner_set_user_permission.

alter table public.user_permissions
  drop constraint if exists user_permissions_key_check;

alter table public.user_permissions
  add constraint user_permissions_key_check check (permission_key in (
    'dashboard.view','pos.use','products.view','products.manage',
    'inventory.view','inventory.adjust','inventory.transfer','sales.view',
    'reports.view','branches.manage','staff.manage','settings.manage',
    'finance.view','finance.manage'
  ));

create or replace function public.owner_set_user_permission(
  p_user_id uuid, p_permission_key text, p_enabled boolean
) returns void
language plpgsql security definer set search_path=public
as $$
begin
  if not exists (
    select 1 from public.profiles
    where id=auth.uid() and role='owner' and is_active=true
  ) then raise exception 'Owner access required'; end if;

  if p_permission_key not in (
    'dashboard.view','pos.use','products.view','products.manage',
    'inventory.view','inventory.adjust','inventory.transfer','sales.view',
    'reports.view','branches.manage','staff.manage','settings.manage',
    'finance.view','finance.manage'
  ) then raise exception 'Unknown permission'; end if;

  if not exists (
    select 1 from public.profiles
    where id=p_user_id and role in ('admin','cashier')
  ) then raise exception 'Target account not found'; end if;

  insert into public.user_permissions(user_id,permission_key,enabled,updated_by)
  values(p_user_id,p_permission_key,p_enabled,auth.uid())
  on conflict(user_id,permission_key) do update
    set enabled=excluded.enabled,updated_at=now(),updated_by=auth.uid();
end;
$$;

create or replace function public.admin_set_staff_permission(
  p_user_id uuid, p_permission_key text, p_enabled boolean
) returns void
language plpgsql security definer set search_path=public
as $$
declare
  v_role text;
  v_active boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;

  select role,is_active into v_role,v_active
  from public.profiles where id=auth.uid();

  if v_role <> 'admin' or v_active is distinct from true then
    raise exception 'Active Admin access required';
  end if;

  if p_permission_key not in (
    'dashboard.view','pos.use','products.view','products.manage',
    'inventory.view','inventory.adjust','inventory.transfer','sales.view',
    'reports.view','branches.manage','staff.manage','settings.manage',
    'finance.view','finance.manage'
  ) then raise exception 'Unknown permission'; end if;

  if not exists (
    select 1 from public.profiles
    where id=p_user_id and role='cashier' and is_active=true
  ) then raise exception 'Staff account not found'; end if;

  -- Staff must have at least one branch and every assigned branch must
  -- also be assigned to the calling Admin. This prevents cross-admin edits.
  if not exists (
    select 1 from public.user_branches where user_id=p_user_id
  ) or exists (
    select 1 from public.user_branches staff_branch
    where staff_branch.user_id=p_user_id
      and not exists (
        select 1 from public.user_branches admin_branch
        where admin_branch.user_id=auth.uid()
          and admin_branch.branch_id=staff_branch.branch_id
      )
  ) then raise exception 'Staff is outside your managed branches'; end if;

  insert into public.user_permissions(user_id,permission_key,enabled,updated_by)
  values(p_user_id,p_permission_key,p_enabled,auth.uid())
  on conflict(user_id,permission_key) do update
    set enabled=excluded.enabled,updated_at=now(),updated_by=auth.uid();
end;
$$;

revoke all on function public.owner_set_user_permission(uuid,text,boolean) from public;
revoke all on function public.admin_set_staff_permission(uuid,text,boolean) from public;
grant execute on function public.owner_set_user_permission(uuid,text,boolean) to authenticated;
grant execute on function public.admin_set_staff_permission(uuid,text,boolean) to authenticated;
