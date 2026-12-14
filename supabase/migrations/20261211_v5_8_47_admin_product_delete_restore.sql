-- YUKK POS V5.8.47 — Admin product deletion and reversible deactivation.
alter table public.sale_items alter column product_id drop not null;

create or replace function public.admin_delete_product(p_product_id uuid)
returns void language plpgsql security definer set search_path=public
as $$
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  if not (public.is_owner_user() or public.is_active_admin_user()) then raise exception 'Only Admin can permanently delete products'; end if;
  if not public.has_permission('products.manage') then raise exception 'Product management permission required'; end if;
  if not public.can_manage_product_tenant(p_product_id) then raise exception 'Product tenant access denied'; end if;

  -- Preserve the historical product name, quantity and price stored on sale_items.
  update public.sale_items set product_id = null where product_id = p_product_id;
  delete from public.branch_inventory where product_id = p_product_id;
  delete from public.stock_movements where product_id = p_product_id;
  delete from public.products where id = p_product_id;

  insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
  values(auth.uid(),'product_deleted','product',p_product_id::text,jsonb_build_object('sales_history_preserved',true));
end;
$$;
revoke all on function public.admin_delete_product(uuid) from public;
grant execute on function public.admin_delete_product(uuid) to authenticated;
