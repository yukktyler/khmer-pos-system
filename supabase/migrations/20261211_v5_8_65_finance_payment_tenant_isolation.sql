-- YUKK POS V5.8.65 — enforce Admin-tenant scope on finance and payment reads/writes.
-- Owner accounts manage Admin accounts; they must not read or write Admin branch ledgers.

drop policy if exists payment_transactions_select_pos_branch
  on public.payment_transactions;

create policy payment_transactions_select_pos_branch
on public.payment_transactions
for select
to authenticated
using (
  public.can_access_branch(branch_id)
  and public.has_permission('pos.use')
);

drop policy if exists expense_records_select_branch
  on public.expense_records;

create policy expense_records_select_branch
on public.expense_records
for select
to authenticated
using (
  public.yukk_can_operate_branch(branch_id)
  and (
    public.has_permission('finance.view')
    or public.has_permission('reports.view')
  )
);

drop policy if exists expense_records_insert_finance
  on public.expense_records;

create policy expense_records_insert_finance
on public.expense_records
for insert
to authenticated
with check (
  created_by = auth.uid()
  and public.yukk_can_operate_branch(branch_id)
  and public.has_permission('finance.manage')
);
