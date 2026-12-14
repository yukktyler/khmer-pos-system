-- YUKK POS: Owner manages Admin accounts only; each Admin owns its Staff.
-- Prevent cross-tenant Staff visibility and management in both RLS and privileged RPCs.

drop policy if exists profiles_select_tenant_scope on public.profiles;
create policy profiles_select_tenant_scope
on public.profiles for select to authenticated
using (
  id = auth.uid()
  or (
    public.is_owner_user()
    and role = 'admin'
  )
  or (
    public.is_active_admin_user()
    and public.admin_can_view_staff(id)
  )
);

drop policy if exists user_branches_select_tenant_scope on public.user_branches;
create policy user_branches_select_tenant_scope
on public.user_branches for select to authenticated
using (
  user_id = auth.uid()
  or (
    public.is_active_admin_user()
    and public.admin_can_view_staff(user_id)
  )
);

drop policy if exists user_permissions_read_tenant_scope on public.user_permissions;
create policy user_permissions_read_tenant_scope
on public.user_permissions for select to authenticated
using (
  user_id = auth.uid()
  or (
    public.is_owner_user()
    and exists (
      select 1 from public.profiles target
      where target.id = user_id and target.role = 'admin'
    )
  )
  or (
    public.is_active_admin_user()
    and public.admin_can_view_staff(user_id)
  )
);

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
    'settings.manage','finance.view','finance.manage'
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
