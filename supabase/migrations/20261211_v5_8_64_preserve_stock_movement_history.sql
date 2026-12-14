-- YUKK POS V5.8.64 — Preserve stock movement history when products are deleted.
-- Existing stock_movements.product_id is NOT NULL and references products(id).
-- Store the product name on each movement, then keep the history row when its
-- product is permanently deleted by nulling only the foreign key.

alter table public.stock_movements
  add column if not exists product_name_snapshot text;

update public.stock_movements sm
set product_name_snapshot = p.name
from public.products p
where sm.product_id = p.id
  and sm.product_name_snapshot is null;

-- A valid existing product FK guarantees every historical non-null product_id
-- resolves to a product for the backfill above.
alter table public.stock_movements
  alter column product_name_snapshot set not null,
  alter column product_id drop not null;

create or replace function public.set_stock_movement_product_snapshot()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Preserve an existing snapshot (especially when ON DELETE SET NULL fires).
  if new.product_name_snapshot is null and new.product_id is not null then
    select p.name
      into new.product_name_snapshot
    from public.products p
    where p.id = new.product_id;
  end if;

  if new.product_name_snapshot is null or btrim(new.product_name_snapshot) = '' then
    raise exception 'Stock movement product name snapshot is required';
  end if;

  return new;
end;
$$;

drop trigger if exists stock_movements_set_product_snapshot
  on public.stock_movements;

create trigger stock_movements_set_product_snapshot
before insert or update of product_id, product_name_snapshot
on public.stock_movements
for each row
execute function public.set_stock_movement_product_snapshot();

alter table public.stock_movements
  drop constraint if exists stock_movements_product_id_fkey;

alter table public.stock_movements
  add constraint stock_movements_product_id_fkey
  foreign key (product_id)
  references public.products(id)
  on delete set null;

create or replace function public.admin_delete_product(p_product_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Active account required';
  end if;

  if not (public.is_owner_user() or public.is_active_admin_user()) then
    raise exception 'Only Admin can permanently delete products';
  end if;

  if not public.has_permission('products.manage') then
    raise exception 'Product management permission required';
  end if;

  if not public.can_manage_product_tenant(p_product_id) then
    raise exception 'Product tenant access denied';
  end if;

  -- Keep sale item snapshots and stock movement history. The stock movement
  -- FK automatically sets product_id to NULL while its name snapshot remains.
  update public.sale_items
  set product_id = null
  where product_id = p_product_id;

  delete from public.branch_inventory
  where product_id = p_product_id;

  delete from public.products
  where id = p_product_id;

  insert into public.activity_logs(user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(),
    'product_deleted',
    'product',
    p_product_id::text,
    jsonb_build_object(
      'sales_history_preserved', true,
      'stock_movement_history_preserved', true
    )
  );
end;
$$;

revoke all on function public.admin_delete_product(uuid) from public;
grant execute on function public.admin_delete_product(uuid) to authenticated;
