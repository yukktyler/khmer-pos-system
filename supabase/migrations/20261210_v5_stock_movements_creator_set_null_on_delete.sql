-- YUKK POS: preserve stock movement audit records when deleting a Staff profile.
-- Keep every stock movement row; clear only the optional creator reference.
alter table public.stock_movements
  alter column created_by drop not null;

alter table public.stock_movements
  drop constraint if exists stock_movements_created_by_fkey;

alter table public.stock_movements
  add constraint stock_movements_created_by_fkey
  foreign key (created_by)
  references public.profiles(id)
  on delete set null;
