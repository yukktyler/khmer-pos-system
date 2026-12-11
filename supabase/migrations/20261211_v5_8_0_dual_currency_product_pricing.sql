-- Dual-currency product prices: USD and KHR are entered and used independently.

alter table public.products
  add column if not exists cost_price_usd numeric(14,2),
  add column if not exists cost_price_khr numeric(14,2) not null default 0,
  add column if not exists selling_price_usd numeric(14,2),
  add column if not exists selling_price_khr numeric(14,2) not null default 0;

update public.products set
  cost_price_usd=coalesce(cost_price_usd,cost_price,0),
  selling_price_usd=coalesce(selling_price_usd,selling_price,0)
where cost_price_usd is null or selling_price_usd is null;

alter table public.products
  alter column cost_price_usd set default 0,
  alter column cost_price_usd set not null,
  alter column selling_price_usd set default 0,
  alter column selling_price_usd set not null;

alter table public.sales add column if not exists currency text not null default 'USD';
alter table public.sales drop constraint if exists sales_currency_check;
alter table public.sales add constraint sales_currency_check check (currency in ('USD','KHR'));

create or replace function public.admin_upsert_product(
 p_id uuid, p_name text, p_sku text, p_category text, p_cost_usd numeric, p_cost_khr numeric,
 p_price_usd numeric, p_price_khr numeric, p_min_stock integer, p_branch_id uuid, p_quantity integer
) returns uuid
language plpgsql security definer set search_path=public
as $$
declare
 v_id uuid;
 v_old_qty integer := 0;
 v_cost numeric(14,2) := 0;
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
 if public.has_permission('finance.view') then
   if p_cost_usd < 0 or p_cost_khr < 0 then raise exception 'Invalid cost'; end if;
   v_cost := coalesce(p_cost_usd,0);
 end if;

 if p_id is null then
   insert into public.products(owner_admin_id,name,sku,category,cost_price,selling_price,cost_price_usd,cost_price_khr,selling_price_usd,selling_price_khr,min_stock)
   values(v_tenant,trim(p_name),trim(p_sku),coalesce(nullif(trim(p_category),''),'General'),v_cost,p_price_usd,v_cost,p_cost_khr,p_price_usd,p_price_khr,p_min_stock)
   returning id into v_id;
 else
   if not exists(select 1 from public.products where id=p_id and owner_admin_id is not distinct from v_tenant) then
     raise exception 'Product not found in this business'; end if;
   if not public.has_permission('finance.view') then
     select cost_price into v_cost from public.products where id=p_id and owner_admin_id is not distinct from v_tenant;
   end if;
   update public.products set name=trim(p_name),sku=trim(p_sku),
     category=coalesce(nullif(trim(p_category),''),'General'),
     cost_price=v_cost,selling_price=p_price_usd,cost_price_usd=v_cost,cost_price_khr=case when public.has_permission('finance.view') then p_cost_khr else cost_price_khr end,selling_price_usd=p_price_usd,selling_price_khr=p_price_khr,min_stock=p_min_stock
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
$$;

create or replace function public.pos_checkout(
 p_branch_id uuid, p_payment_method text, p_items jsonb, p_discount numeric default 0, p_currency text default 'USD'
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_sale_id uuid; v_invoice text; v_subtotal numeric(14,2):=0; v_total numeric(14,2);
 v_item jsonb; v_product public.products%rowtype; v_qty integer; v_branch_tenant uuid; v_currency text:=upper(coalesce(p_currency,'USD'));
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Unauthorized'; end if;
 if not public.has_permission('pos.use') then raise exception 'POS permission required'; end if;
 if not public.can_access_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
 select owner_admin_id into v_branch_tenant from public.branches where id=p_branch_id;
 if not found then raise exception 'Branch not found'; end if;
 if (public.is_owner_user() and v_branch_tenant is not null)
    or (public.is_active_admin_user() and v_branch_tenant is distinct from auth.uid()) then
   raise exception 'Business tenant access denied'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Cart is empty'; end if;
 if v_currency not in ('USD','KHR') then raise exception 'Unsupported currency'; end if;
 if p_discount<0 then raise exception 'Invalid discount'; end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
   v_qty := (v_item->>'quantity')::integer;
   if v_qty<=0 then raise exception 'Invalid quantity'; end if;
   select * into v_product from public.products
   where id=(v_item->>'product_id')::uuid and is_active
     and owner_admin_id is not distinct from v_branch_tenant;
   if not found then raise exception 'Product not found in this business'; end if;
   perform 1 from public.branch_inventory where branch_id=p_branch_id and product_id=v_product.id for update;
   if not found then raise exception 'Inventory record missing'; end if;
   if (select quantity from public.branch_inventory where branch_id=p_branch_id and product_id=v_product.id)<v_qty
     then raise exception 'Insufficient stock'; end if;
   v_subtotal:=v_subtotal+(case when v_currency='KHR' then v_product.selling_price_khr else v_product.selling_price_usd end)*v_qty;
 end loop;
 if p_discount>v_subtotal then raise exception 'Discount exceeds subtotal'; end if;
 v_total:=v_subtotal-p_discount;
 v_invoice:='INV-'||to_char(now(),'YYYYMMDD-HH24MISS')||'-'||upper(substr(gen_random_uuid()::text,1,4));
 insert into public.sales(invoice_no,branch_id,cashier_id,subtotal,discount,total,payment_method,payment_status,currency)
 values(v_invoice,p_branch_id,auth.uid(),v_subtotal,p_discount,v_total,p_payment_method,
 case when lower(p_payment_method)='cash' then 'paid' else 'pending' end,v_currency) returning id into v_sale_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
   v_qty:=(v_item->>'quantity')::integer;
   select * into v_product from public.products where id=(v_item->>'product_id')::uuid
     and owner_admin_id is not distinct from v_branch_tenant;
   update public.branch_inventory set quantity=quantity-v_qty,updated_at=now()
    where branch_id=p_branch_id and product_id=v_product.id;
   insert into public.sale_items(sale_id,product_id,product_name,quantity,unit_price,unit_cost)
    values(v_sale_id,v_product.id,v_product.name,v_qty,(case when v_currency='KHR' then v_product.selling_price_khr else v_product.selling_price_usd end),(case when v_currency='KHR' then v_product.cost_price_khr else v_product.cost_price_usd end));
   insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
    values(p_branch_id,v_product.id,'sale',-v_qty,v_invoice,auth.uid());
 end loop;
 insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
 values(auth.uid(),'pos_checkout','sale',v_sale_id::text,jsonb_build_object('invoice',v_invoice,'total',v_total,'branch',p_branch_id));
 return jsonb_build_object('sale_id',v_sale_id,'invoice_no',v_invoice,'subtotal',v_subtotal,'discount',p_discount,'total',v_total);
end; $$;

create or replace function public.pos_create_payment_intent(
  p_branch_id uuid, p_payment_method text, p_provider text, p_currency text,
  p_items jsonb, p_discount numeric default 0
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_user_id uuid := auth.uid(); v_role text; v_branch_tenant uuid;
  v_sale_id uuid; v_payment_id uuid; v_invoice text;
  v_subtotal numeric(14,2):=0; v_total numeric(14,2); v_payment_amount numeric(14,2);
  v_exchange_rate numeric(14,4):=1; v_item jsonb; v_product public.products%rowtype;
  v_qty integer; v_method text:=lower(trim(p_payment_method));
  v_provider text:=lower(trim(p_provider)); v_currency text:=upper(trim(p_currency)); v_order_ref text;
begin
  if v_user_id is null or not public.is_active_user() then raise exception 'Unauthorized'; end if;
  select lower(role) into v_role from public.profiles where id=v_user_id and is_active=true;
  if not public.can_access_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
  select owner_admin_id into v_branch_tenant from public.branches where id=p_branch_id;
  if not found then raise exception 'Branch not found'; end if;
  if (v_role='owner' and v_branch_tenant is not null)
     or (v_role='admin' and v_branch_tenant is distinct from v_user_id)
     or (v_role not in ('owner','admin') and not exists(
       select 1 from public.user_branches where user_id=v_user_id and branch_id=p_branch_id
     )) then raise exception 'Business tenant access denied'; end if;
  if v_role not in ('owner','admin') and not exists (
    select 1 from public.user_permissions where user_id=v_user_id and permission_key='pos.use' and enabled=true
  ) then raise exception 'POS permission required'; end if;
  if not ((v_provider='aba_payway' and v_method='aba payway') or (v_provider='bakong_direct' and v_method='khqr')) then
    raise exception 'Payment provider and method do not match'; end if;
  if v_currency not in ('USD','KHR') then raise exception 'Unsupported payment currency'; end if;
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Cart is empty'; end if;
  if p_discount is null or p_discount<0 then raise exception 'Invalid discount'; end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'product_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'Invalid product'; end if;
    if coalesce(v_item->>'quantity','') !~ '^[1-9][0-9]*$' then raise exception 'Invalid quantity'; end if;
    v_qty:=(v_item->>'quantity')::integer;
    if v_qty>10000 then raise exception 'Quantity too large'; end if;
    select * into v_product from public.products
    where id=(v_item->>'product_id')::uuid and is_active
      and owner_admin_id is not distinct from v_branch_tenant;
    if not found then raise exception 'Product not found in this business'; end if;
    perform 1 from public.branch_inventory where branch_id=p_branch_id and product_id=v_product.id for update;
    if not found then raise exception 'Inventory record missing'; end if;
    if (select quantity from public.branch_inventory where branch_id=p_branch_id and product_id=v_product.id)<v_qty then raise exception 'Insufficient stock'; end if;
    v_subtotal:=v_subtotal+(case when v_currency='KHR' then v_product.selling_price_khr else v_product.selling_price_usd end)*v_qty;
  end loop;
  if p_discount>v_subtotal then raise exception 'Discount exceeds subtotal'; end if;
  v_total:=v_subtotal-p_discount;
  if v_total<=0 then raise exception 'Payment total must be greater than zero'; end if;
  v_payment_amount:=case when v_currency='KHR' then round(v_total,0) else round(v_total,2) end;
  if v_currency='KHR' and v_payment_amount<100 then raise exception 'ABA PayWay minimum amount is 100 KHR'; end if;
  if v_currency='USD' and v_payment_amount<0.01 then raise exception 'ABA PayWay minimum amount is 0.01 USD'; end if;
  v_invoice:='INV-'||to_char(now(),'YYYYMMDD-HH24MISS')||'-'||upper(substr(gen_random_uuid()::text,1,6));
  v_order_ref:='YK'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,18));
  insert into public.sales(invoice_no,branch_id,cashier_id,subtotal,discount,total,payment_method,payment_status,currency)
  values(v_invoice,p_branch_id,v_user_id,v_subtotal,p_discount,v_total,v_method,'pending',v_currency) returning id into v_sale_id;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty:=(v_item->>'quantity')::integer;
    select * into v_product from public.products where id=(v_item->>'product_id')::uuid
      and owner_admin_id is not distinct from v_branch_tenant;
    update public.branch_inventory set quantity=quantity-v_qty,updated_at=now()
    where branch_id=p_branch_id and product_id=v_product.id;
    insert into public.sale_items(sale_id,product_id,product_name,quantity,unit_price,unit_cost)
    values(v_sale_id,v_product.id,v_product.name,v_qty,(case when v_currency='KHR' then v_product.selling_price_khr else v_product.selling_price_usd end),(case when v_currency='KHR' then v_product.cost_price_khr else v_product.cost_price_usd end));
    insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
    values(p_branch_id,v_product.id,'payment_hold',-v_qty,v_invoice,v_user_id);
  end loop;
  insert into public.payment_transactions(branch_id,sale_id,provider,currency,amount,status,order_reference,expires_at,created_by,exchange_rate)
  values(p_branch_id,v_sale_id,v_provider,v_currency,v_payment_amount,'pending',v_order_ref,now()+interval '10 minutes',v_user_id,v_exchange_rate)
  returning id into v_payment_id;
  insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
  values(v_user_id,'payment_intent_created','payment_transaction',v_payment_id::text,
    jsonb_build_object('invoice_no',v_invoice,'provider',v_provider,'currency',v_currency,'amount',v_payment_amount,'branch_id',p_branch_id));
  return jsonb_build_object('payment_transaction_id',v_payment_id,'sale_id',v_sale_id,'invoice_no',v_invoice,
    'order_reference',v_order_ref,'provider',v_provider,'currency',v_currency,'amount',v_payment_amount,
    'expires_at',now()+interval '10 minutes');
end; $$;

revoke all on function public.admin_upsert_product(uuid,text,text,text,numeric,numeric,numeric,numeric,integer,uuid,integer) from public;
grant execute on function public.admin_upsert_product(uuid,text,text,text,numeric,numeric,numeric,numeric,integer,uuid,integer) to authenticated;
revoke all on function public.pos_checkout(uuid,text,jsonb,numeric,text) from public;
grant execute on function public.pos_checkout(uuid,text,jsonb,numeric,text) to authenticated;

-- Disable legacy single-price RPC entry points so clients cannot bypass dual pricing.
revoke all on function public.admin_upsert_product(uuid,text,text,text,numeric,numeric,integer,uuid,integer) from authenticated, public;
revoke all on function public.pos_checkout(uuid,text,jsonb,numeric) from authenticated, public;
