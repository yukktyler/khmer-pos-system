-- YUKK POS V5.8.46 — remove the leftover global SKU uniqueness rule.
-- SKU uniqueness must be scoped to each business tenant, not shared globally.
do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conrelid = 'public.products'::regclass
      and conname = 'products_sku_unique_idx'
  ) then
    alter table public.products drop constraint products_sku_unique_idx;
  end if;
end
$$;

drop index if exists public.products_sku_unique_idx;

create unique index if not exists products_tenant_sku_uidx
  on public.products (
    coalesce(owner_admin_id, '00000000-0000-0000-0000-000000000000'::uuid),
    sku
  );

comment on index public.products_tenant_sku_uidx is
  'SKU must be unique within each business tenant; different tenants may reuse a SKU.';
