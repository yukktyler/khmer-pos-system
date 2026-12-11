-- Finance category management, scoped to each branch.
create table if not exists public.finance_categories (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  created_by uuid not null references public.profiles(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now()
);

create unique index if not exists finance_categories_branch_name_unique
  on public.finance_categories(branch_id, lower(name));

insert into public.finance_categories(branch_id, name, created_by)
select distinct e.branch_id, btrim(e.category), min(e.created_by::text)::uuid
from public.expense_records e
group by e.branch_id, btrim(e.category)
on conflict do nothing;

alter table public.finance_categories enable row level security;

drop policy if exists finance_categories_select_branch on public.finance_categories;
create policy finance_categories_select_branch
on public.finance_categories for select to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active
      and (
        p.role = 'owner'
        or (
          exists (select 1 from public.user_branches ub
                  where ub.user_id = auth.uid() and ub.branch_id = finance_categories.branch_id)
          and exists (select 1 from public.user_permissions up
                      where up.user_id = auth.uid()
                        and up.permission_key in ('finance.manage','finance.view','reports.view')
                        and up.enabled = true)
        )
      )
  )
);

drop policy if exists finance_categories_insert_manage on public.finance_categories;
create policy finance_categories_insert_manage
on public.finance_categories for insert to authenticated
with check (
  created_by = auth.uid()
  and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active
      and (
        p.role = 'owner'
        or (
          exists (select 1 from public.user_branches ub
                  where ub.user_id = auth.uid() and ub.branch_id = finance_categories.branch_id)
          and exists (select 1 from public.user_permissions up
                      where up.user_id = auth.uid()
                        and up.permission_key = 'finance.manage' and up.enabled = true)
        )
      )
  )
);

drop policy if exists finance_categories_delete_manage on public.finance_categories;
create policy finance_categories_delete_manage
on public.finance_categories for delete to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active
      and (
        p.role = 'owner'
        or (
          exists (select 1 from public.user_branches ub
                  where ub.user_id = auth.uid() and ub.branch_id = finance_categories.branch_id)
          and exists (select 1 from public.user_permissions up
                      where up.user_id = auth.uid()
                        and up.permission_key = 'finance.manage' and up.enabled = true)
        )
      )
  )
);
