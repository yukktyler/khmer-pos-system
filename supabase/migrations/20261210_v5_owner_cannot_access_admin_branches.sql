-- YUKK POS: Admin branch ownership is private to each Admin tenant.
-- Owner continues managing Admin accounts, but cannot view or mutate Admin branches.

create or replace function public.can_access_branch(p_branch uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    (
      public.is_active_admin_user()
      and exists (
        select 1 from public.branches b
        where b.id = p_branch
          and b.owner_admin_id = auth.uid()
      )
    )
    or
    (
      public.is_active_cashier_user()
      and exists (
        select 1
        from public.user_branches ub
        join public.branches target_branch on target_branch.id = ub.branch_id
        where ub.user_id = auth.uid()
          and ub.branch_id = p_branch
          and target_branch.owner_admin_id is not null
          and not exists (
            select 1
            from public.user_branches other_ub
            join public.branches other_branch on other_branch.id = other_ub.branch_id
            where other_ub.user_id = auth.uid()
              and other_branch.owner_admin_id is distinct from target_branch.owner_admin_id
          )
      )
    );
$$;

drop policy if exists branches_select_tenant_scope on public.branches;
create policy branches_select_tenant_scope
on public.branches for select
using (
  (public.is_active_admin_user() and owner_admin_id = auth.uid())
  or (
    public.is_active_cashier_user()
    and public.can_access_branch(id)
  )
);

drop policy if exists branches_insert_owner_or_admin on public.branches;
drop policy if exists branches_insert_admin_only on public.branches;
create policy branches_insert_admin_only
on public.branches for insert
with check (
  public.is_active_admin_user()
  and owner_admin_id = auth.uid()
);

drop policy if exists branches_update_owner_or_admin on public.branches;
drop policy if exists branches_update_admin_only on public.branches;
create policy branches_update_admin_only
on public.branches for update
using (
  public.is_active_admin_user()
  and owner_admin_id = auth.uid()
)
with check (
  public.is_active_admin_user()
  and owner_admin_id = auth.uid()
);

drop policy if exists branches_delete_owner_only on public.branches;
drop policy if exists branches_delete_admin_only on public.branches;
create policy branches_delete_admin_only
on public.branches for delete
using (
  public.is_active_admin_user()
  and owner_admin_id = auth.uid()
);

drop policy if exists user_branches_select_tenant_scope on public.user_branches;
create policy user_branches_select_tenant_scope
on public.user_branches for select
using (
  user_id = auth.uid()
  or (
    public.is_active_admin_user()
    and public.admin_can_view_staff(user_id)
  )
);

revoke all on function public.can_access_branch(uuid) from public;
grant execute on function public.can_access_branch(uuid) to authenticated;
