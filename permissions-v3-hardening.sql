-- YUKK POS permissions v3 hardening
-- Run AFTER permissions-v1.sql and permissions-v2-security.sql.
-- Additive only. Does not delete sales, inventory, or user data.

create or replace function public.admin_upsert_product(
 p_id uuid, p_name text, p_sku text, p_category text, p_cost numeric,
 p_price numeric, p_min_stock integer, p_branch_id uuid, p_quantity integer
) returns uuid
language plpgsql security definer set search_path=public
as $$
declare
 v_id uuid;
 v_old_qty integer := 0;
 v_cost numeric(14,2) := 0;
 v_inventory_exists boolean := false;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.has_permission('products.manage') then raise exception 'Product management permission required'; end if;
 if not public.can_access_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
 if coalesce(trim(p_name),'')='' or coalesce(trim(p_sku),'')='' then raise exception 'Name and SKU are required'; end if;
 if p_price < 0 or p_min_stock < 0 or p_quantity < 0 then raise exception 'Invalid negative value'; end if;
 if public.has_permission('finance.view') then
   if p_cost < 0 then raise exception 'Invalid cost'; end if;
   v_cost := coalesce(p_cost,0);
 end if;

 if p_id is null then
   insert into public.products(name,sku,category,cost_price,selling_price,min_stock)
   values(trim(p_name),trim(p_sku),coalesce(nullif(trim(p_category),''),'General'),v_cost,p_price,p_min_stock)
   returning id into v_id;
 else
   if not exists(select 1 from public.products where id=p_id) then raise exception 'Product not found'; end if;
   if not public.has_permission('finance.view') then
     select cost_price into v_cost from public.products where id=p_id;
   end if;
   update public.products set name=trim(p_name),sku=trim(p_sku),
     category=coalesce(nullif(trim(p_category),''),'General'),
     cost_price=v_cost,selling_price=p_price,min_stock=p_min_stock
   where id=p_id returning id into v_id;
 end if;

 select quantity into v_old_qty from public.branch_inventory
 where branch_id=p_branch_id and product_id=v_id for update;
 v_inventory_exists := found;
 v_old_qty := coalesce(v_old_qty,0);
 if p_quantity <> v_old_qty and not public.has_permission('inventory.adjust') then
   raise exception 'Stock adjustment permission required';
 end if;
 if not v_inventory_exists or p_quantity <> v_old_qty then
   insert into public.branch_inventory(branch_id,product_id,quantity)
   values(p_branch_id,v_id,p_quantity)
   on conflict(branch_id,product_id) do update set quantity=excluded.quantity,updated_at=now();
   if p_quantity <> v_old_qty then
     insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
     values(p_branch_id,v_id,'product_save_adjustment',p_quantity-v_old_qty,'Product save',auth.uid());
   end if;
 end if;
 insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
 values(auth.uid(),'admin_upsert_product','product',v_id::text,jsonb_build_object('branch_id',p_branch_id));
 return v_id;
end;
$$;

create or replace function public.admin_set_product_active(p_product_id uuid,p_is_active boolean)
returns void language plpgsql security definer set search_path=public
as $$
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.has_permission('products.manage') then raise exception 'Product management permission required'; end if;
 if not exists(select 1 from public.products where id=p_product_id) then raise exception 'Product not found'; end if;
 update public.products set is_active=p_is_active where id=p_product_id;
 insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
 values(auth.uid(),case when p_is_active then 'product_activated' else 'product_deactivated' end,'product',p_product_id::text,'{}'::jsonb);
end;
$$;

create or replace function public.admin_set_product_image(
 p_product_id uuid,p_image_path text,p_image_url text
) returns void language plpgsql security definer set search_path=public
as $$
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.has_permission('products.manage') then raise exception 'Product management permission required'; end if;
 if p_image_path is null or p_image_url is null then raise exception 'Image path and URL required'; end if;
 update public.products set image_path=p_image_path,image_url=p_image_url where id=p_product_id;
 if not found then raise exception 'Product not found'; end if;
end;
$$;


create or replace function public.admin_update_product_category(p_old_category text,p_new_category text)
returns integer language plpgsql security definer set search_path=public
as $$
declare v_count integer;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.has_permission('products.manage') then raise exception 'Product management permission required'; end if;
 if nullif(trim(p_old_category),'') is null or nullif(trim(p_new_category),'') is null then raise exception 'Category names are required'; end if;
 update public.products set category=trim(p_new_category) where category=trim(p_old_category);
 get diagnostics v_count = row_count;
 return v_count;
end;
$$;

revoke all on function public.admin_update_product_category(text,text) from public;
revoke all on function public.admin_upsert_product(uuid,text,text,text,numeric,numeric,integer,uuid,integer) from public;
revoke all on function public.admin_set_product_active(uuid,boolean) from public;
revoke all on function public.admin_set_product_image(uuid,text,text) from public;
grant execute on function public.admin_update_product_category(text,text) to authenticated;
grant execute on function public.admin_upsert_product(uuid,text,text,text,numeric,numeric,integer,uuid,integer) to authenticated;
grant execute on function public.admin_set_product_active(uuid,boolean) to authenticated;
grant execute on function public.admin_set_product_image(uuid,text,text) to authenticated;
