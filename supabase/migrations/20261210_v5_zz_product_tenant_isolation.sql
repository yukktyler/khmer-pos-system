-- YUKK POS V5.5.7 — Product catalog tenant isolation
-- Safe legacy migration: split shared legacy catalog rows by branch tenant.
-- The first tenant (Owner/null when present, otherwise the first Admin UUID) keeps
-- the original product ID; other tenants receive a clone. Inventory, stock history
-- and historical sale lines are remapped to the matching tenant clone.
alter table public.products
  add column if not exists owner_admin_id uuid;

create table if not exists public.yukk_product_tenant_map (
  old_product_id uuid not null,
  tenant_id uuid,
  new_product_id uuid not null
);
truncate table public.yukk_product_tenant_map;
revoke all on table public.yukk_product_tenant_map from public, anon, authenticated;

with tenant_links as (
  select bi.product_id, b.owner_admin_id as tenant_id
  from public.branch_inventory bi
  join public.branches b on b.id=bi.branch_id
  union
  select sm.product_id, b.owner_admin_id
  from public.stock_movements sm
  join public.branches b on b.id=sm.branch_id
  union
  select si.product_id, b.owner_admin_id
  from public.sale_items si
  join public.sales s on s.id=si.sale_id
  join public.branches b on b.id=s.branch_id
  where si.product_id is not null
), ranked_tenants as (
  select product_id, tenant_id,
         row_number() over (
           partition by product_id
           order by tenant_id nulls first
         ) as tenant_rank
  from tenant_links
)
insert into public.yukk_product_tenant_map(old_product_id,tenant_id,new_product_id)
select product_id,tenant_id,
       case when tenant_rank=1 then product_id else gen_random_uuid() end
from ranked_tenants;

-- Create a separate product row for every additional business tenant.
insert into public.products(
  id,owner_admin_id,name,sku,category,cost_price,selling_price,min_stock,
  is_active,created_at,image_path,image_url
)
select m.new_product_id,m.tenant_id,p.name,p.sku,p.category,p.cost_price,
       p.selling_price,p.min_stock,p.is_active,p.created_at,p.image_path,p.image_url
from public.yukk_product_tenant_map m
join public.products p on p.id=m.old_product_id
where m.new_product_id<>m.old_product_id;

-- Assign each original product to its retained tenant.
update public.products p
set owner_admin_id=m.tenant_id
from public.yukk_product_tenant_map m
where m.old_product_id=p.id and m.new_product_id=m.old_product_id;

-- Repoint operational and historical records to the matching tenant copy.
update public.branch_inventory bi
set product_id=m.new_product_id
from public.yukk_product_tenant_map m, public.branches b
where bi.product_id=m.old_product_id
  and bi.branch_id=b.id
  and b.owner_admin_id is not distinct from m.tenant_id
  and m.new_product_id<>m.old_product_id;

update public.stock_movements sm
set product_id=m.new_product_id
from public.yukk_product_tenant_map m, public.branches b
where sm.product_id=m.old_product_id
  and sm.branch_id=b.id
  and b.owner_admin_id is not distinct from m.tenant_id
  and m.new_product_id<>m.old_product_id;

update public.sale_items si
set product_id=m.new_product_id
from public.yukk_product_tenant_map m, public.sales s, public.branches b
where si.product_id=m.old_product_id
  and si.sale_id=s.id
  and s.branch_id=b.id
  and b.owner_admin_id is not distinct from m.tenant_id
  and m.new_product_id<>m.old_product_id;

drop table if exists public.yukk_product_tenant_map;

create index if not exists products_owner_admin_id_idx
  on public.products(owner_admin_id);

-- SKU uniqueness is per business, not global. Owner's catalog is its own tenant.
alter table public.products drop constraint if exists products_sku_key;
drop index if exists public.products_sku_key;
create unique index if not exists products_tenant_sku_uidx
  on public.products (coalesce(owner_admin_id, '00000000-0000-0000-0000-000000000000'::uuid), sku);

create or replace function public.product_tenant_matches_branch(p_product_id uuid, p_branch_id uuid)
returns boolean
language sql stable security definer set search_path=public
as $$
  select exists (
    select 1
    from public.products p
    join public.branches b on b.id = p_branch_id
    where p.id = p_product_id
      and p.owner_admin_id is not distinct from b.owner_admin_id
      and public.can_access_branch(p_branch_id)
      and (
        (public.is_owner_user() and b.owner_admin_id is null)
        or (public.is_active_admin_user() and b.owner_admin_id = auth.uid())
        or (
          public.is_active_cashier_user()
          and exists (
            select 1 from public.user_branches ub
            where ub.user_id = auth.uid() and ub.branch_id = p_branch_id
          )
        )
      )
  );
$$;

create or replace function public.can_manage_product_tenant(p_product_id uuid)
returns boolean
language sql stable security definer set search_path=public
as $$
  select exists (
    select 1 from public.products p
    where p.id = p_product_id
      and (
        (public.is_owner_user() and p.owner_admin_id is null)
        or (public.is_active_admin_user() and p.owner_admin_id = auth.uid())
        or (
          public.is_active_cashier_user()
          and exists (
            select 1
            from public.user_branches ub
            join public.branches b on b.id = ub.branch_id
            where ub.user_id = auth.uid()
              and b.owner_admin_id is not distinct from p.owner_admin_id
          )
        )
      )
  );
$$;

-- Remove every older products policy, including the former all-authenticated read policy.
do $$
declare pol record;
begin
  for pol in
    select policyname from pg_policies
    where schemaname='public' and tablename='products'
  loop
    execute format('drop policy if exists %I on public.products', pol.policyname);
  end loop;
end $$;

create policy products_select_own_tenant
on public.products for select to authenticated
using (
  (public.has_permission('products.view') or public.has_permission('pos.use'))
  and (
  (public.is_owner_user() and owner_admin_id is null)
  or (public.is_active_admin_user() and owner_admin_id = auth.uid())
  or (
    public.is_active_cashier_user()
    and exists (
      select 1
      from public.user_branches ub
      join public.branches b on b.id = ub.branch_id
      where ub.user_id = auth.uid()
        and b.owner_admin_id is not distinct from products.owner_admin_id
    )
  )
  )
);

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
 if p_price is null or p_price < 0 or p_min_stock < 0 or p_quantity < 0 then raise exception 'Invalid negative value'; end if;
 if public.has_permission('finance.view') then
   if p_cost < 0 then raise exception 'Invalid cost'; end if;
   v_cost := coalesce(p_cost,0);
 end if;

 if p_id is null then
   insert into public.products(owner_admin_id,name,sku,category,cost_price,selling_price,min_stock)
   values(v_tenant,trim(p_name),trim(p_sku),coalesce(nullif(trim(p_category),''),'General'),v_cost,p_price,p_min_stock)
   returning id into v_id;
 else
   if not exists(select 1 from public.products where id=p_id and owner_admin_id is not distinct from v_tenant) then
     raise exception 'Product not found in this business'; end if;
   if not public.has_permission('finance.view') then
     select cost_price into v_cost from public.products where id=p_id and owner_admin_id is not distinct from v_tenant;
   end if;
   update public.products set name=trim(p_name),sku=trim(p_sku),
     category=coalesce(nullif(trim(p_category),''),'General'),
     cost_price=v_cost,selling_price=p_price,min_stock=p_min_stock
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

create or replace function public.admin_set_product_active(p_product_id uuid,p_is_active boolean)
returns void language plpgsql security definer set search_path=public
as $$
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.has_permission('products.manage') then raise exception 'Product management permission required'; end if;
 if not public.can_manage_product_tenant(p_product_id) then raise exception 'Product tenant access denied'; end if;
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
 if not public.can_manage_product_tenant(p_product_id) then raise exception 'Product tenant access denied'; end if;
 if p_image_path is null or p_image_url is null then raise exception 'Image path and URL required'; end if;
 update public.products set image_path=p_image_path,image_url=p_image_url where id=p_product_id;
end;
$$;

create or replace function public.admin_update_product_category(p_old_category text,p_new_category text)
returns integer language plpgsql security definer set search_path=public
as $$
declare v_count integer; v_tenant uuid;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.has_permission('products.manage') then raise exception 'Product management permission required'; end if;
 if nullif(trim(p_old_category),'') is null or nullif(trim(p_new_category),'') is null then raise exception 'Category names are required'; end if;
 if public.is_owner_user() then v_tenant := null;
 elsif public.is_active_admin_user() then v_tenant := auth.uid();
 else
   select b.owner_admin_id into v_tenant
   from public.user_branches ub join public.branches b on b.id=ub.branch_id
   where ub.user_id=auth.uid() limit 1;
 end if;
 update public.products set category=trim(p_new_category)
 where category=trim(p_old_category) and owner_admin_id is not distinct from v_tenant;
 get diagnostics v_count = row_count;
 return v_count;
end;
$$;

-- Keep normal POS checkout inside the selected branch's tenant.
create or replace function public.pos_checkout(
 p_branch_id uuid, p_payment_method text, p_items jsonb, p_discount numeric default 0
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_sale_id uuid; v_invoice text; v_subtotal numeric(14,2):=0; v_total numeric(14,2);
 v_item jsonb; v_product public.products%rowtype; v_qty integer; v_branch_tenant uuid;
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
   v_subtotal:=v_subtotal+v_product.selling_price*v_qty;
 end loop;
 if p_discount>v_subtotal then raise exception 'Discount exceeds subtotal'; end if;
 v_total:=v_subtotal-p_discount;
 v_invoice:='INV-'||to_char(now(),'YYYYMMDD-HH24MISS')||'-'||upper(substr(gen_random_uuid()::text,1,4));
 insert into public.sales(invoice_no,branch_id,cashier_id,subtotal,discount,total,payment_method,payment_status)
 values(v_invoice,p_branch_id,auth.uid(),v_subtotal,p_discount,v_total,p_payment_method,
 case when lower(p_payment_method)='cash' then 'paid' else 'pending' end) returning id into v_sale_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
   v_qty:=(v_item->>'quantity')::integer;
   select * into v_product from public.products where id=(v_item->>'product_id')::uuid
     and owner_admin_id is not distinct from v_branch_tenant;
   update public.branch_inventory set quantity=quantity-v_qty,updated_at=now()
    where branch_id=p_branch_id and product_id=v_product.id;
   insert into public.sale_items(sale_id,product_id,product_name,quantity,unit_price,unit_cost)
    values(v_sale_id,v_product.id,v_product.name,v_qty,v_product.selling_price,v_product.cost_price);
   insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
    values(p_branch_id,v_product.id,'sale',-v_qty,v_invoice,auth.uid());
 end loop;
 insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
 values(auth.uid(),'pos_checkout','sale',v_sale_id::text,jsonb_build_object('invoice',v_invoice,'total',v_total,'branch',p_branch_id));
 return jsonb_build_object('sale_id',v_sale_id,'invoice_no',v_invoice,'subtotal',v_subtotal,'discount',p_discount,'total',v_total);
end; $$;

-- ABA/Bakong payment intent uses the same branch/product tenant boundary.
create or replace function public.pos_create_payment_intent(
  p_branch_id uuid, p_payment_method text, p_provider text, p_currency text,
  p_items jsonb, p_discount numeric default 0
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_user_id uuid := auth.uid(); v_role text; v_branch_tenant uuid;
  v_sale_id uuid; v_payment_id uuid; v_invoice text;
  v_subtotal numeric(14,2):=0; v_total numeric(14,2); v_payment_amount numeric(14,2);
  v_exchange_rate numeric(14,4):=4100; v_item jsonb; v_product public.products%rowtype;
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
  if v_currency='KHR' and v_branch_tenant is not null then
    select usd_khr_rate into v_exchange_rate from public.admin_exchange_rates where admin_id=v_branch_tenant;
  end if;
  if v_exchange_rate is null or v_exchange_rate<1 or v_exchange_rate>1000000 then v_exchange_rate:=4100; end if;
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
    v_subtotal:=v_subtotal+v_product.selling_price*v_qty;
  end loop;
  if p_discount>v_subtotal then raise exception 'Discount exceeds subtotal'; end if;
  v_total:=v_subtotal-p_discount;
  if v_total<=0 then raise exception 'Payment total must be greater than zero'; end if;
  v_payment_amount:=case when v_currency='KHR' then round(v_total*v_exchange_rate,0) else round(v_total,2) end;
  if v_currency='KHR' and v_payment_amount<100 then raise exception 'ABA PayWay minimum amount is 100 KHR'; end if;
  if v_currency='USD' and v_payment_amount<0.01 then raise exception 'ABA PayWay minimum amount is 0.01 USD'; end if;
  v_invoice:='INV-'||to_char(now(),'YYYYMMDD-HH24MISS')||'-'||upper(substr(gen_random_uuid()::text,1,6));
  v_order_ref:='YK'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,18));
  insert into public.sales(invoice_no,branch_id,cashier_id,subtotal,discount,total,payment_method,payment_status)
  values(v_invoice,p_branch_id,v_user_id,v_subtotal,p_discount,v_total,v_method,'pending') returning id into v_sale_id;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty:=(v_item->>'quantity')::integer;
    select * into v_product from public.products where id=(v_item->>'product_id')::uuid
      and owner_admin_id is not distinct from v_branch_tenant;
    update public.branch_inventory set quantity=quantity-v_qty,updated_at=now()
    where branch_id=p_branch_id and product_id=v_product.id;
    insert into public.sale_items(sale_id,product_id,product_name,quantity,unit_price,unit_cost)
    values(v_sale_id,v_product.id,v_product.name,v_qty,v_product.selling_price,v_product.cost_price);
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

revoke all on function public.product_tenant_matches_branch(uuid,uuid) from public;
revoke all on function public.can_manage_product_tenant(uuid) from public;
revoke all on function public.admin_update_product_category(text,text) from public;
revoke all on function public.admin_upsert_product(uuid,text,text,text,numeric,numeric,integer,uuid,integer) from public;
revoke all on function public.admin_set_product_active(uuid,boolean) from public;
revoke all on function public.admin_set_product_image(uuid,text,text) from public;
revoke all on function public.pos_checkout(uuid,text,jsonb,numeric) from public;
revoke all on function public.pos_create_payment_intent(uuid,text,text,text,jsonb,numeric) from public;
grant execute on function public.product_tenant_matches_branch(uuid,uuid) to authenticated;
grant execute on function public.can_manage_product_tenant(uuid) to authenticated;
grant execute on function public.admin_update_product_category(text,text) to authenticated;
grant execute on function public.admin_upsert_product(uuid,text,text,text,numeric,numeric,integer,uuid,integer) to authenticated;
grant execute on function public.admin_set_product_active(uuid,boolean) to authenticated;
grant execute on function public.admin_set_product_image(uuid,text,text) to authenticated;
grant execute on function public.pos_checkout(uuid,text,jsonb,numeric) to authenticated;
grant execute on function public.pos_create_payment_intent(uuid,text,text,text,jsonb,numeric) to authenticated;


-- Stock transfer and stock count are SECURITY DEFINER functions too; enforce
-- the same product/branch tenant boundary at the database layer.
create or replace function public.yukk_stock_transfer(
  p_from_branch_id uuid, p_to_branch_id uuid, p_product_id uuid,
  p_quantity integer, p_reference text default null
) returns jsonb
language plpgsql security definer set search_path=public,auth
as $$
declare v_from_qty integer; v_ref text;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  if p_from_branch_id is null or p_to_branch_id is null or p_product_id is null then raise exception 'Branch and product are required'; end if;
  if p_from_branch_id=p_to_branch_id then raise exception 'Source and destination branches must differ'; end if;
  if p_quantity is null or p_quantity<=0 then raise exception 'Quantity must be a positive integer'; end if;
  if not public.has_permission('inventory.transfer') then raise exception 'Stock transfer permission required'; end if;
  if not exists(select 1 from public.products where id=p_product_id and is_active=true) then raise exception 'Product is unavailable'; end if;
  if not public.product_tenant_matches_branch(p_product_id,p_from_branch_id)
     or not public.product_tenant_matches_branch(p_product_id,p_to_branch_id) then
    raise exception 'Product and branches must belong to the same business';
  end if;
  if not exists(select 1 from public.branches where id=p_from_branch_id and is_active=true)
     or not exists(select 1 from public.branches where id=p_to_branch_id and is_active=true) then
    raise exception 'Both branches must be active';
  end if;
  select quantity into v_from_qty from public.branch_inventory
  where branch_id=p_from_branch_id and product_id=p_product_id for update;
  if not found then v_from_qty:=0; end if;
  if v_from_qty<p_quantity then raise exception 'Insufficient source stock'; end if;
  update public.branch_inventory set quantity=quantity-p_quantity,updated_at=now()
  where branch_id=p_from_branch_id and product_id=p_product_id;
  insert into public.branch_inventory(branch_id,product_id,quantity,updated_at)
  values(p_to_branch_id,p_product_id,p_quantity,now())
  on conflict(branch_id,product_id) do update
  set quantity=public.branch_inventory.quantity+excluded.quantity,updated_at=now();
  v_ref:=coalesce(nullif(trim(p_reference),''),'Branch transfer')||' ['||gen_random_uuid()::text||']';
  insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
  values
    (p_from_branch_id,p_product_id,'transfer_out',-p_quantity,v_ref||' to '||p_to_branch_id::text,auth.uid()),
    (p_to_branch_id,p_product_id,'transfer_in',p_quantity,v_ref||' from '||p_from_branch_id::text,auth.uid());
  return jsonb_build_object('success',true,'quantity',p_quantity,'from_branch_id',p_from_branch_id,'to_branch_id',p_to_branch_id);
end;
$$;

create or replace function public.yukk_stock_take(
  p_branch_id uuid,p_product_id uuid,p_counted_quantity integer,p_note text default null
) returns jsonb
language plpgsql security definer set search_path=public,auth
as $$
declare v_current integer; v_delta integer;
begin
  if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
  if p_branch_id is null or p_product_id is null then raise exception 'Branch and product are required'; end if;
  if p_counted_quantity is null or p_counted_quantity<0 then raise exception 'Counted quantity cannot be negative'; end if;
  if not public.has_permission('inventory.adjust') then raise exception 'Stock adjustment permission required'; end if;
  if not exists(select 1 from public.products where id=p_product_id and is_active=true) then raise exception 'Product is unavailable'; end if;
  if not public.product_tenant_matches_branch(p_product_id,p_branch_id) then
    raise exception 'Product and branch must belong to the same business';
  end if;
  if not exists(select 1 from public.branches where id=p_branch_id and is_active=true) then raise exception 'Branch is inactive'; end if;
  select quantity into v_current from public.branch_inventory
  where branch_id=p_branch_id and product_id=p_product_id for update;
  if not found then v_current:=0; end if;
  v_delta:=p_counted_quantity-v_current;
  insert into public.branch_inventory(branch_id,product_id,quantity,updated_at)
  values(p_branch_id,p_product_id,p_counted_quantity,now())
  on conflict(branch_id,product_id) do update set quantity=excluded.quantity,updated_at=now();
  if v_delta<>0 then
    insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
    values(p_branch_id,p_product_id,'stock_take',v_delta,coalesce(nullif(trim(p_note),''),'Stock take'),auth.uid());
  end if;
  return jsonb_build_object('success',true,'previous_quantity',v_current,'counted_quantity',p_counted_quantity,'delta',v_delta);
end;
$$;

-- Product-image writes must also prove that the first storage path segment
-- is a product UUID owned by the caller's business.
drop policy if exists "YUKK product images permission insert" on storage.objects;
create policy "YUKK product images permission insert" on storage.objects for insert to authenticated
with check (
  bucket_id='product-images'
  and public.has_permission('products.manage')
  and case when split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.can_manage_product_tenant(split_part(name,'/',1)::uuid) else false end
);
drop policy if exists "YUKK product images permission update" on storage.objects;
create policy "YUKK product images permission update" on storage.objects for update to authenticated
using (
  bucket_id='product-images'
  and case when split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.can_manage_product_tenant(split_part(name,'/',1)::uuid) else false end
)
with check (
  bucket_id='product-images'
  and public.has_permission('products.manage')
  and case when split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.can_manage_product_tenant(split_part(name,'/',1)::uuid) else false end
);
drop policy if exists "YUKK product images permission delete" on storage.objects;
create policy "YUKK product images permission delete" on storage.objects for delete to authenticated
using (
  bucket_id='product-images'
  and public.has_permission('products.manage')
  and case when split_part(name,'/',1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    then public.can_manage_product_tenant(split_part(name,'/',1)::uuid) else false end
);

revoke all on function public.yukk_stock_transfer(uuid,uuid,uuid,integer,text) from public;
revoke all on function public.yukk_stock_take(uuid,uuid,integer,text) from public;
grant execute on function public.yukk_stock_transfer(uuid,uuid,uuid,integer,text) to authenticated;
grant execute on function public.yukk_stock_take(uuid,uuid,integer,text) to authenticated;
