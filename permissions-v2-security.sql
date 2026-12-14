-- YUKK POS Advanced Permissions v2 — server-side enforcement
-- Run once AFTER permissions-v1.sql. Additive and safe for existing sales/data.
-- Do not run the v1 migration again.

create or replace function public.pos_checkout(
 p_branch_id uuid, p_payment_method text, p_items jsonb, p_discount numeric default 0
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_sale_id uuid; v_invoice text; v_subtotal numeric(14,2):=0; v_total numeric(14,2);
 v_item jsonb; v_product public.products%rowtype; v_qty integer;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Unauthorized'; end if;
 if not public.has_permission('pos.use') then raise exception 'POS permission required'; end if;
 if not public.can_access_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Cart is empty'; end if;
 if p_discount<0 then raise exception 'Invalid discount'; end if;
 for v_item in select * from jsonb_array_elements(p_items) loop
   v_qty := (v_item->>'quantity')::integer;
   if v_qty<=0 then raise exception 'Invalid quantity'; end if;
   select * into v_product from public.products where id=(v_item->>'product_id')::uuid and is_active;
   if not found then raise exception 'Product not found'; end if;
   perform 1 from public.branch_inventory where branch_id=p_branch_id and product_id=v_product.id for update;
   if not found then raise exception 'Inventory record missing'; end if;
   if (select quantity from public.branch_inventory where branch_id=p_branch_id and product_id=v_product.id)<v_qty then raise exception 'Insufficient stock'; end if;
   v_subtotal:=v_subtotal+v_product.selling_price*v_qty;
 end loop;
 if p_discount>v_subtotal then raise exception 'Discount exceeds subtotal'; end if;
 v_total:=v_subtotal-p_discount;
 v_invoice:='INV-'||to_char(now(),'YYYYMMDD-HH24MISS')||'-'||upper(substr(gen_random_uuid()::text,1,4));
 insert into public.sales(invoice_no,branch_id,cashier_id,subtotal,discount,total,payment_method,payment_status)
 values(v_invoice,p_branch_id,auth.uid(),v_subtotal,p_discount,v_total,p_payment_method,case when lower(p_payment_method)='cash' then 'paid' else 'pending' end) returning id into v_sale_id;
 for v_item in select * from jsonb_array_elements(p_items) loop
   v_qty:=(v_item->>'quantity')::integer;
   select * into v_product from public.products where id=(v_item->>'product_id')::uuid;
   update public.branch_inventory set quantity=quantity-v_qty,updated_at=now() where branch_id=p_branch_id and product_id=v_product.id;
   insert into public.sale_items(sale_id,product_id,product_name,quantity,unit_price,unit_cost) values(v_sale_id,v_product.id,v_product.name,v_qty,v_product.selling_price,v_product.cost_price);
   insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by) values(p_branch_id,v_product.id,'sale',-v_qty,v_invoice,auth.uid());
 end loop;
 insert into public.activity_logs(user_id,action,entity,entity_id,metadata) values(auth.uid(),'pos_checkout','sale',v_sale_id::text,jsonb_build_object('invoice',v_invoice,'total',v_total,'branch',p_branch_id));
 return jsonb_build_object('sale_id',v_sale_id,'invoice_no',v_invoice,'subtotal',v_subtotal,'discount',p_discount,'total',v_total);
end; $$;
revoke all on function public.pos_checkout(uuid,text,jsonb,numeric) from public;
grant execute on function public.pos_checkout(uuid,text,jsonb,numeric) to authenticated;


create or replace function public.yukk_stock_transfer(
  p_from_branch_id uuid,
  p_to_branch_id uuid,
  p_product_id uuid,
  p_quantity integer,
  p_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_active boolean;
  v_from_qty integer;
  v_ref text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_from_branch_id is null or p_to_branch_id is null or p_product_id is null then
    raise exception 'Branch and product are required';
  end if;
  if p_from_branch_id = p_to_branch_id then raise exception 'Source and destination branches must differ'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Quantity must be a positive integer'; end if;

  select role, is_active into v_role, v_active
  from public.profiles where id = auth.uid();
  if not found or v_active is distinct from true then
    raise exception 'Active account required';
  end if;

  if not public.has_permission('inventory.transfer') then raise exception 'Stock transfer permission required'; end if;

  if not public.can_access_branch(p_from_branch_id) or not public.can_access_branch(p_to_branch_id) then
    raise exception 'Branch access denied';
  end if;

  if not exists (select 1 from public.branches where id = p_from_branch_id and is_active = true)
     or not exists (select 1 from public.branches where id = p_to_branch_id and is_active = true) then
    raise exception 'Both branches must be active';
  end if;
  if not exists (select 1 from public.products where id = p_product_id and is_active = true) then
    raise exception 'Product is unavailable';
  end if;

  select quantity into v_from_qty
  from public.branch_inventory
  where branch_id = p_from_branch_id and product_id = p_product_id
  for update;
  if not found then v_from_qty := 0; end if;
  if v_from_qty < p_quantity then raise exception 'Insufficient source stock'; end if;

  update public.branch_inventory
  set quantity = quantity - p_quantity, updated_at = now()
  where branch_id = p_from_branch_id and product_id = p_product_id;

  insert into public.branch_inventory(branch_id, product_id, quantity, updated_at)
  values (p_to_branch_id, p_product_id, p_quantity, now())
  on conflict (branch_id, product_id)
  do update set quantity = public.branch_inventory.quantity + excluded.quantity, updated_at = now();

  v_ref := coalesce(nullif(trim(p_reference), ''), 'Branch transfer') || ' [' || gen_random_uuid()::text || ']';
  insert into public.stock_movements(branch_id, product_id, movement_type, quantity_delta, reference, created_by)
  values
    (p_from_branch_id, p_product_id, 'transfer_out', -p_quantity, v_ref || ' to ' || p_to_branch_id::text, auth.uid()),
    (p_to_branch_id, p_product_id, 'transfer_in', p_quantity, v_ref || ' from ' || p_from_branch_id::text, auth.uid());

  return jsonb_build_object('success', true, 'quantity', p_quantity, 'from_branch_id', p_from_branch_id, 'to_branch_id', p_to_branch_id);
end;
$$;



create or replace function public.yukk_stock_take(
  p_branch_id uuid,
  p_product_id uuid,
  p_counted_quantity integer,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_active boolean;
  v_current integer;
  v_delta integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_branch_id is null or p_product_id is null then raise exception 'Branch and product are required'; end if;
  if p_counted_quantity is null or p_counted_quantity < 0 then raise exception 'Counted quantity cannot be negative'; end if;

  select role, is_active into v_role, v_active
  from public.profiles where id = auth.uid();
  if not found or v_active is distinct from true then
    raise exception 'Active account required';
  end if;
  if not public.has_permission('inventory.adjust') then raise exception 'Stock adjustment permission required'; end if;
  if not public.can_access_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
  if not exists (select 1 from public.branches where id = p_branch_id and is_active = true) then raise exception 'Branch is inactive'; end if;
  if not exists (select 1 from public.products where id = p_product_id and is_active = true) then raise exception 'Product is unavailable'; end if;

  select quantity into v_current from public.branch_inventory
  where branch_id = p_branch_id and product_id = p_product_id for update;
  if not found then v_current := 0; end if;
  v_delta := p_counted_quantity - v_current;

  insert into public.branch_inventory(branch_id, product_id, quantity, updated_at)
  values (p_branch_id, p_product_id, p_counted_quantity, now())
  on conflict (branch_id, product_id)
  do update set quantity = excluded.quantity, updated_at = now();

  if v_delta <> 0 then
    insert into public.stock_movements(branch_id, product_id, movement_type, quantity_delta, reference, created_by)
    values (p_branch_id, p_product_id, 'stock_take', v_delta, coalesce(nullif(trim(p_note), ''), 'Stock take'), auth.uid());
  end if;

  return jsonb_build_object('success', true, 'previous_quantity', v_current, 'counted_quantity', p_counted_quantity, 'delta', v_delta);
end;
$$;



-- Read permissions follow the same rules as the application.
drop policy if exists "products read authenticated" on public.products;
create policy "products read authenticated" on public.products for select
using (public.is_active_user() and (public.has_permission('products.view') or public.has_permission('pos.use')));

drop policy if exists "inventory read assigned branch" on public.branch_inventory;
create policy "inventory read assigned branch" on public.branch_inventory for select
using (public.can_access_branch(branch_id) and (public.has_permission('inventory.view') or public.has_permission('pos.use')));

drop policy if exists "sales read assigned branch" on public.sales;
create policy "sales read assigned branch" on public.sales for select
using (public.can_access_branch(branch_id) and (public.has_permission('sales.view') or public.has_permission('reports.view')));

drop policy if exists "sale items read authorized sale" on public.sale_items;
create policy "sale items read authorized sale" on public.sale_items for select
using ((public.has_permission('sales.view') or public.has_permission('reports.view')) and exists(select 1 from public.sales s where s.id=sale_id and public.can_access_branch(s.branch_id)));

drop policy if exists "stock movements read assigned branch" on public.stock_movements;
create policy "stock movements read assigned branch" on public.stock_movements for select
using (public.can_access_branch(branch_id) and (public.has_permission('inventory.view') or public.has_permission('inventory.adjust') or public.has_permission('inventory.transfer')));

-- Product image writes require the product-management permission, not just the admin role.
-- Drop both legacy and current names so this migration is safe to rerun.
drop policy if exists "YUKK product images permission insert" on storage.objects;
drop policy if exists "YUKK product images permission update" on storage.objects;
drop policy if exists "YUKK product images permission delete" on storage.objects;
drop policy if exists "YUKK product images admin insert" on storage.objects;
create policy "YUKK product images permission insert" on storage.objects for insert to authenticated
with check (bucket_id='product-images' and public.has_permission('products.manage'));

drop policy if exists "YUKK product images admin update" on storage.objects;
create policy "YUKK product images permission update" on storage.objects for update to authenticated
using (bucket_id='product-images' and public.has_permission('products.manage'))
with check (bucket_id='product-images' and public.has_permission('products.manage'));

drop policy if exists "YUKK product images admin delete" on storage.objects;
create policy "YUKK product images permission delete" on storage.objects for delete to authenticated
using (bucket_id='product-images' and public.has_permission('products.manage'));

revoke all on function public.pos_checkout(uuid,text,jsonb,numeric) from public;
revoke all on function public.yukk_stock_transfer(uuid,uuid,uuid,integer,text) from public;
revoke all on function public.yukk_stock_take(uuid,uuid,integer,text) from public;
grant execute on function public.pos_checkout(uuid,text,jsonb,numeric) to authenticated;
grant execute on function public.yukk_stock_transfer(uuid,uuid,uuid,integer,text) to authenticated;
grant execute on function public.yukk_stock_take(uuid,uuid,integer,text) to authenticated;
