-- Phase 1: close financial-field permission bypass and reject missing cashier close cash.
-- Applied to Supabase as migration 20261213124140_phase1_financial_integrity_hardening.
-- CREATE OR REPLACE preserves existing function signatures and grants.

CREATE OR REPLACE FUNCTION public.admin_upsert_product(
  p_id uuid, p_name text, p_sku text, p_category text,
  p_cost_usd numeric, p_cost_khr numeric, p_price_usd numeric, p_price_khr numeric,
  p_min_stock integer, p_branch_id uuid, p_quantity integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
 v_id uuid;
 v_old_qty integer := 0;
 v_cost numeric(14,2) := 0;
 v_cost_khr numeric(14,2) := 0;
 v_inventory_exists boolean := false;
 v_tenant uuid;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.has_permission('products.manage') then raise exception 'Product management permission required'; end if;
 if not public.can_access_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
 select owner_admin_id into v_tenant from public.branches where id=p_branch_id;
 if not found then raise exception 'Branch not found'; end if;
 if (public.is_owner_user() and v_tenant is not null)
    or (public.is_active_admin_user() and v_tenant is distinct from auth.uid())
    or (not public.is_owner_user() and not public.is_active_admin_user()
        and not exists(select 1 from public.user_branches where user_id=auth.uid() and branch_id=p_branch_id))
 then raise exception 'Business tenant access denied'; end if;
 if coalesce(trim(p_name),'')='' or coalesce(trim(p_sku),'')='' then raise exception 'Name and SKU are required'; end if;
 if p_price_usd is null or p_price_khr is null or p_price_usd < 0 or p_price_khr < 0 or p_min_stock < 0 or p_quantity < 0 then raise exception 'Invalid negative value'; end if;

 -- Cost fields are writable only when the caller has finance.view.
 if public.has_permission('finance.view') then
   if p_cost_usd < 0 or p_cost_khr < 0 then raise exception 'Invalid cost'; end if;
   v_cost := coalesce(p_cost_usd,0);
   v_cost_khr := coalesce(p_cost_khr,0);
 end if;

 if p_id is null then
   insert into public.products(owner_admin_id,name,sku,category,cost_price,selling_price,cost_price_usd,cost_price_khr,selling_price_usd,selling_price_khr,min_stock)
   values(v_tenant,trim(p_name),trim(p_sku),coalesce(nullif(trim(p_category),''),'General'),v_cost,p_price_usd,v_cost,v_cost_khr,p_price_usd,p_price_khr,p_min_stock)
   returning id into v_id;
 else
   if not exists(select 1 from public.products where id=p_id and owner_admin_id is not distinct from v_tenant) then
     raise exception 'Product not found in this business'; end if;
   if not public.has_permission('finance.view') then
     select cost_price into v_cost from public.products where id=p_id and owner_admin_id is not distinct from v_tenant;
   end if;
   update public.products set name=trim(p_name),sku=trim(p_sku),
     category=coalesce(nullif(trim(p_category),''),'General'),
     cost_price=v_cost,selling_price=p_price_usd,cost_price_usd=v_cost,
     cost_price_khr=case when public.has_permission('finance.view') then v_cost_khr else cost_price_khr end,
     selling_price_usd=p_price_usd,selling_price_khr=p_price_khr,min_stock=p_min_stock
   where id=p_id and owner_admin_id is not distinct from v_tenant returning id into v_id;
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
$function$;

CREATE OR REPLACE FUNCTION public.yukk_close_cashier_shift(
  p_shift_id uuid, p_closing_cash numeric, p_note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
 v_shift public.cashier_shifts%rowtype;
 v_expected numeric;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 select * into v_shift
 from public.cashier_shifts
 where id=p_shift_id and status='open'
   and (cashier_id=auth.uid() or public.has_permission('shifts.manage'))
 for update;
 if not found then raise exception 'Open shift not found or access denied'; end if;
 if not public.yukk_can_operate_branch(v_shift.branch_id) then raise exception 'Branch access denied'; end if;
 if p_closing_cash is null or p_closing_cash < 0 then
   raise exception 'Closing cash is required and cannot be negative';
 end if;
 select v_shift.opening_cash
   + coalesce((select sum(s.total) from public.sales s where s.branch_id=v_shift.branch_id and s.cashier_id=v_shift.cashier_id and lower(s.payment_method)='cash' and s.payment_status in ('paid','refunded') and s.created_at between v_shift.opened_at and now()),0)
   - coalesce((select sum(r.total) from public.sale_returns r join public.sales s on s.id=r.sale_id where r.branch_id=v_shift.branch_id and s.cashier_id=v_shift.cashier_id and lower(r.refund_method)='cash' and r.created_at between v_shift.opened_at and now()),0)
 into v_expected;
 update public.cashier_shifts set closing_cash=p_closing_cash,expected_cash=v_expected,
 variance=p_closing_cash-v_expected,status='closed',closed_at=now(),note=coalesce(p_note,note)
 where id=p_shift_id;
 return jsonb_build_object('expected_cash',v_expected,'closing_cash',p_closing_cash,'variance',p_closing_cash-v_expected);
end;
$function$;
