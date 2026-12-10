-- YUKK POS v5.3.0 — branch-scoped income and expense records
create table if not exists public.expense_records (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete restrict,
  entry_type text not null check (entry_type in ('income','expense')),
  category text not null check (length(btrim(category)) between 1 and 80),
  description text,
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency in ('USD','KHR')),
  payment_method text not null check (payment_method in ('cash','bank')),
  created_by uuid not null references public.profiles(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists expense_records_branch_created_idx
  on public.expense_records(branch_id, created_at desc);

alter table public.expense_records enable row level security;

drop policy if exists expense_records_select_branch on public.expense_records;
create policy expense_records_select_branch
on public.expense_records for select to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active
      and (
        p.role = 'owner'
        or (
          exists (select 1 from public.user_branches ub
                  where ub.user_id = auth.uid() and ub.branch_id = expense_records.branch_id)
          and exists (select 1 from public.user_permissions up
                      where up.user_id = auth.uid() and up.permission_key in ('reports.view','finance.view') and up.enabled = true)
        )
      )
  )
);

drop policy if exists expense_records_insert_finance on public.expense_records;
create policy expense_records_insert_finance
on public.expense_records for insert to authenticated
with check (
  created_by = auth.uid()
  and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active
      and (
        p.role = 'owner'
        or (
          exists (select 1 from public.user_branches ub
                  where ub.user_id = auth.uid() and ub.branch_id = expense_records.branch_id)
          and exists (select 1 from public.user_permissions up
                      where up.user_id = auth.uid() and up.permission_key = 'finance.manage' and up.enabled = true)
        )
      )
  )
);
