-- YUKK POS: preserve sales history when a Staff account is deleted.
-- Sales rows remain intact; only the cashier profile reference is cleared.
alter table public.sales
  alter column cashier_id drop not null;

alter table public.sales
  drop constraint if exists sales_cashier_id_fkey;

alter table public.sales
  add constraint sales_cashier_id_fkey
  foreign key (cashier_id)
  references public.profiles(id)
  on delete set null;
