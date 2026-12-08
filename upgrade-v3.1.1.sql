-- KHMER POS V3.1.1 additive upgrade for the EXISTING V3.1 project.
-- Do NOT rerun the original schema. Run this once in Supabase SQL Editor.
-- Admin-only RPCs; browser users never receive direct table write permissions.

create or replace function public.admin_upsert_product(
  p_id uuid,
  p_name text,
  p_sku text,
  p_category text,
  p_cost numeric,
  p_price numeric,
  p_min_stock integer,
  p_branch_id uuid,
  p_quantity integer
) returns uuid
language plpgsql security definer set search_path=public
as $$
declare v_id uuid;
declare v_old_qty integer := 0;
declare v_delta integer := 0;
begin
  if not public.is_admin_user() then raise exception 'Admin access required'; end if;
  if not public.can_access_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
  if coalesce(trim(p_name),'')='' or coalesce(trim(p_sku),'')='' then raise exception 'Name and SKU are required'; end if;
  if p_cost<0 or p_price<0 or p_min_stock<0 or p_quantity<0 then raise exception 'Invalid negative value'; end if;

  if p_id is null then
    insert into public.products(name,sku,category,cost_price,selling_price,min_stock)
    values(trim(p_name),trim(p_sku),coalesce(nullif(trim(p_category),''),'General'),p_cost,p_price,p_min_stock)
    returning id into v_id;
  else
    update public.products set name=trim(p_name),sku=trim(p_sku),
      category=coalesce(nullif(trim(p_category),''),'General'),
      cost_price=p_cost,selling_price=p_price,min_stock=p_min_stock
    where id=p_id returning id into v_id;
    if v_id is null then raise exception 'Product not found'; end if;
  end if;

  select quantity into v_old_qty from public.branch_inventory
    where branch_id=p_branch_id and product_id=v_id for update;
  v_old_qty := coalesce(v_old_qty,0);
  v_delta := p_quantity - v_old_qty;

  insert into public.branch_inventory(branch_id,product_id,quantity)
  values(p_branch_id,v_id,p_quantity)
  on conflict(branch_id,product_id) do update set quantity=excluded.quantity,updated_at=now();

  if v_delta <> 0 then
    insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
    values(p_branch_id,v_id,'product_save_adjustment',v_delta,'Product save',auth.uid());
  end if;

  insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
  values(auth.uid(),'admin_upsert_product','product',v_id::text,jsonb_build_object('branch_id',p_branch_id,'quantity',p_quantity));
  return v_id;
end;
$$;

create or replace function public.admin_adjust_stock(
  p_branch_id uuid,
  p_product_id uuid,
  p_delta integer,
  p_note text default null
) returns integer
language plpgsql security definer set search_path=public
as $$
declare v_qty integer;
begin
  if not public.is_admin_user() then raise exception 'Admin access required'; end if;
  if not public.can_access_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
  if p_delta=0 then raise exception 'Adjustment cannot be zero'; end if;
  update public.branch_inventory set quantity=quantity+p_delta,updated_at=now()
  where branch_id=p_branch_id and product_id=p_product_id and quantity+p_delta>=0
  returning quantity into v_qty;
  if v_qty is null then raise exception 'Inventory missing or insufficient stock'; end if;
  insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
  values(p_branch_id,p_product_id,'adjustment',p_delta,coalesce(p_note,'Manual adjustment'),auth.uid());
  insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
  values(auth.uid(),'admin_adjust_stock','inventory',p_product_id::text,jsonb_build_object('branch_id',p_branch_id,'delta',p_delta));
  return v_qty;
end;
$$;

revoke all on function public.admin_upsert_product(uuid,text,text,text,numeric,numeric,integer,uuid,integer) from public;
revoke all on function public.admin_adjust_stock(uuid,uuid,integer,text) from public;
grant execute on function public.admin_upsert_product(uuid,text,text,text,numeric,numeric,integer,uuid,integer) to authenticated;
grant execute on function public.admin_adjust_stock(uuid,uuid,integer,text) to authenticated;
