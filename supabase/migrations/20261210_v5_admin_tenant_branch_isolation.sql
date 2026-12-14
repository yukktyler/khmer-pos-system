-- YUKK POS v5.5.1 — Isolated Admin businesses and automatic Main Branch
-- Assign legacy branches only when exactly one active Admin membership identifies the owner.
-- Ambiguous/shared legacy branches remain unowned for Owner review.

alter table public.branches
  add column if not exists owner_admin_id uuid references public.profiles(id) on delete cascade;

update public.branches b
set owner_admin_id = (
  select min(ub.user_id::text)::uuid
  from public.user_branches ub
  join public.profiles p on p.id = ub.user_id and p.role = 'admin' and p.is_active = true
  where ub.branch_id = b.id
  having count(distinct ub.user_id) = 1
)
where b.owner_admin_id is null
  and exists (
    select 1 from public.user_branches ub
    join public.profiles p on p.id = ub.user_id and p.role = 'admin' and p.is_active = true
    where ub.branch_id = b.id
  );

alter table public.branches enable row level security;
alter table public.profiles enable row level security;
alter table public.user_branches enable row level security;

create index if not exists branches_owner_admin_id_idx on public.branches(owner_admin_id);

create or replace function public.is_owner_user()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'owner' and is_active = true
  );
$$;

create or replace function public.is_active_admin_user()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_active = true
  );
$$;

create or replace function public.admin_can_view_staff(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles target
    where target.id = p_user_id
      and target.role = 'cashier'
      and exists (select 1 from public.user_branches ub where ub.user_id = target.id)
      and not exists (
        select 1 from public.user_branches ub
        join public.branches b on b.id = ub.branch_id
        where ub.user_id = target.id
          and b.owner_admin_id is distinct from auth.uid()
      )
  );
$$;

create or replace function public.is_active_cashier_user()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'cashier' and is_active = true
  );
$$;

create or replace function public.can_access_branch(p_branch uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_owner_user()
    or (
      public.is_active_admin_user()
      and exists (
        select 1 from public.branches b
        where b.id = p_branch and b.owner_admin_id = auth.uid()
      )
    )
    or (
      public.is_active_cashier_user()
      and exists (
        select 1
        from public.user_branches ub
        join public.branches target_branch on target_branch.id = ub.branch_id
        where ub.user_id = auth.uid()
          and ub.branch_id = p_branch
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

-- Replace broad legacy policies that treated every Admin as a global administrator.
do $$
declare p record;
begin
  for p in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename in ('profiles','user_branches','branches')
  loop
    execute format('drop policy if exists %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

create policy profiles_select_tenant_scope
on public.profiles for select
using (
  public.is_owner_user()
  or id = auth.uid()
  or (
    public.is_active_admin_user()
    and public.admin_can_view_staff(id)
  )
);

create policy user_branches_select_tenant_scope
on public.user_branches for select
using (
  public.is_owner_user()
  or user_id = auth.uid()
  or (
    public.is_active_admin_user()
    and public.admin_can_view_staff(user_id)
  )
);

create policy branches_select_tenant_scope
on public.branches for select
using (public.can_access_branch(id));

create policy branches_insert_owner_or_admin
on public.branches for insert
with check (
  (public.is_owner_user() and owner_admin_id is null)
  or (public.is_active_admin_user() and owner_admin_id = auth.uid())
);

create policy branches_update_owner_or_admin
on public.branches for update
using (public.is_owner_user() or (public.is_active_admin_user() and owner_admin_id = auth.uid()))
with check (public.is_owner_user() or (public.is_active_admin_user() and owner_admin_id = auth.uid()));

create policy branches_delete_owner_only
on public.branches for delete
using (public.is_owner_user());

-- Every Admin-created branch is automatically assigned to its owning Admin.
create or replace function public.attach_admin_branch_membership()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.owner_admin_id is not null then
    insert into public.user_branches(user_id, branch_id)
    values (new.owner_admin_id, new.id)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_attach_admin_branch_membership on public.branches;
create trigger trg_attach_admin_branch_membership
after insert on public.branches
for each row execute function public.attach_admin_branch_membership();

revoke all on function public.is_owner_user() from public;
revoke all on function public.is_active_admin_user() from public;
revoke all on function public.is_active_cashier_user() from public;
revoke all on function public.admin_can_view_staff(uuid) from public;
revoke all on function public.can_access_branch(uuid) from public;
grant execute on function public.is_owner_user() to authenticated;
grant execute on function public.is_active_admin_user() to authenticated;
grant execute on function public.is_active_cashier_user() to authenticated;
grant execute on function public.admin_can_view_staff(uuid) to authenticated;
grant execute on function public.can_access_branch(uuid) to authenticated;
