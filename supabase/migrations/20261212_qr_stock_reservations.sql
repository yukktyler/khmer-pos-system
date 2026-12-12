-- YUKK POS QR stock reservation lifecycle. Applied to Supabase project amqsfdykxdycmmxbhwlk.
create table if not exists public.payment_stock_reservations (
  payment_transaction_id uuid not null references public.payment_transactions(id) on delete cascade,
  branch_id uuid not null,
  product_id uuid not null,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(),
  primary key (payment_transaction_id, product_id)
);
create index if not exists payment_stock_reservations_branch_product_idx
  on public.payment_stock_reservations(branch_id, product_id);
alter table public.payment_stock_reservations enable row level security;
revoke all on public.payment_stock_reservations from anon, authenticated;
grant all on public.payment_stock_reservations to service_role;

CREATE OR REPLACE FUNCTION public.pos_create_payment_intent(p_branch_id uuid, p_payment_method text, p_provider text, p_currency text, p_items jsonb, p_discount numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_branch_tenant uuid;
  v_sale_id uuid;
  v_payment_id uuid;
  v_invoice text;
  v_subtotal numeric(14,2) := 0;
  v_total numeric(14,2);
  v_payment_amount numeric(14,2);
  v_exchange_rate numeric(14,4) := 1;
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty integer;
  v_stock integer;
  v_reserved integer;
  v_line record;
  v_method text := lower(trim(p_payment_method));
  v_provider text := lower(trim(p_provider));
  v_currency text := upper(trim(p_currency));
  v_order_ref text;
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
  if not public.has_permission('pos.use') then raise exception 'POS permission required'; end if;
  if not ((v_provider='aba_payway' and v_method='aba payway')
       or (v_provider='bakong_direct' and v_method='khqr')) then
    raise exception 'Payment provider and method do not match';
  end if;
  if v_currency not in ('USD','KHR') then raise exception 'Unsupported payment currency'; end if;
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Cart is empty'; end if;
  if p_discount is null or p_discount<0 then raise exception 'Invalid discount'; end if;

  -- Lock each inventory row in deterministic order and reserve only uncommitted stock.
  for v_line in
    select (x->>'product_id')::uuid as product_id, sum((x->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items) x
    group by (x->>'product_id')::uuid
    order by (x->>'product_id')::uuid
  loop
    select * into v_product from public.products
    where id=v_line.product_id and is_active
      and owner_admin_id is not distinct from v_branch_tenant;
    if not found then raise exception 'Product not found in this business'; end if;
    select quantity into v_stock from public.branch_inventory
    where branch_id=p_branch_id and product_id=v_line.product_id for update;
    if not found then raise exception 'Inventory record missing'; end if;
    select coalesce(sum(r.quantity),0)::integer into v_reserved
    from public.payment_stock_reservations r
    join public.payment_transactions pt on pt.id=r.payment_transaction_id
    where r.branch_id=p_branch_id and r.product_id=v_line.product_id
      and pt.status='pending' and pt.expires_at>now();
    if v_stock-v_reserved < v_line.quantity then raise exception 'Insufficient available stock'; end if;
  end loop;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'quantity','') !~ '^[1-9][0-9]*$' then raise exception 'Invalid quantity'; end if;
    v_qty := (v_item->>'quantity')::integer;
    if v_qty>10000 then raise exception 'Quantity too large'; end if;
    select * into v_product from public.products
    where id=(v_item->>'product_id')::uuid and is_active
      and owner_admin_id is not distinct from v_branch_tenant;
    if not found then raise exception 'Product not found in this business'; end if;
    v_subtotal := v_subtotal +
      (case when v_currency='KHR' then v_product.selling_price_khr else v_product.selling_price_usd end)*v_qty;
  end loop;

  if p_discount>v_subtotal then raise exception 'Discount exceeds subtotal'; end if;
  v_total := v_subtotal-p_discount;
  if v_total<=0 then raise exception 'Payment total must be greater than zero'; end if;
  v_payment_amount := case when v_currency='KHR' then round(v_total,0) else round(v_total,2) end;
  if v_currency='KHR' and v_payment_amount<100 then raise exception 'ABA PayWay minimum amount is 100 KHR'; end if;
  if v_currency='USD' and v_payment_amount<0.01 then raise exception 'ABA PayWay minimum amount is 0.01 USD'; end if;

  v_invoice := 'INV-'||to_char(now(),'YYYYMMDD-HH24MISS')||'-'||upper(substr(gen_random_uuid()::text,1,6));
  v_order_ref := 'YK'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,18));
  insert into public.sales(invoice_no,branch_id,cashier_id,subtotal,discount,total,payment_method,payment_status,currency)
  values(v_invoice,p_branch_id,v_user_id,v_subtotal,p_discount,v_total,v_method,'pending',v_currency)
  returning id into v_sale_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from public.products where id=(v_item->>'product_id')::uuid
      and owner_admin_id is not distinct from v_branch_tenant;
    insert into public.sale_items(sale_id,product_id,product_name,quantity,unit_price,unit_cost)
    values(v_sale_id,v_product.id,v_product.name,v_qty,
      (case when v_currency='KHR' then v_product.selling_price_khr else v_product.selling_price_usd end),
      (case when v_currency='KHR' then v_product.cost_price_khr else v_product.cost_price_usd end));
  end loop;

  insert into public.payment_transactions(branch_id,sale_id,provider,currency,amount,status,order_reference,expires_at,created_by,exchange_rate)
  values(p_branch_id,v_sale_id,v_provider,v_currency,v_payment_amount,'pending',v_order_ref,now()+interval '10 minutes',v_user_id,v_exchange_rate)
  returning id into v_payment_id;

  insert into public.payment_stock_reservations(payment_transaction_id,branch_id,product_id,quantity)
  select v_payment_id,p_branch_id,(x->>'product_id')::uuid,sum((x->>'quantity')::integer)::integer
  from jsonb_array_elements(p_items) x
  group by (x->>'product_id')::uuid;

  insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
  values(v_user_id,'payment_intent_created','payment_transaction',v_payment_id::text,
    jsonb_build_object('invoice_no',v_invoice,'provider',v_provider,'currency',v_currency,'amount',v_payment_amount,'branch_id',p_branch_id,'stock_reserved',true));
  return jsonb_build_object('payment_transaction_id',v_payment_id,'sale_id',v_sale_id,'invoice_no',v_invoice,
    'order_reference',v_order_ref,'provider',v_provider,'currency',v_currency,'amount',v_payment_amount,
    'expires_at',now()+interval '10 minutes');
end;
$function$
;

CREATE OR REPLACE FUNCTION public.pos_checkout(p_branch_id uuid, p_payment_method text, p_items jsonb, p_discount numeric DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
 return public.pos_checkout(p_branch_id,p_payment_method,p_items,p_discount,'USD');
end;
$function$
;

CREATE OR REPLACE FUNCTION public.pos_checkout(p_branch_id uuid, p_payment_method text, p_items jsonb, p_discount numeric DEFAULT 0, p_currency text DEFAULT 'USD'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
 v_sale_id uuid; v_invoice text; v_subtotal numeric(14,2):=0; v_total numeric(14,2);
 v_item jsonb; v_product public.products%rowtype; v_qty integer; v_branch_tenant uuid;
 v_currency text:=upper(coalesce(p_currency,'USD')); v_line record; v_stock integer; v_reserved integer;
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
 if p_discount is null or p_discount<0 then raise exception 'Invalid discount'; end if;

 -- Lock all relevant inventory rows in deterministic order; exclude QR reservations.
 for v_line in
   select (x->>'product_id')::uuid as product_id, sum((x->>'quantity')::integer)::integer as quantity
   from jsonb_array_elements(p_items) x
   group by (x->>'product_id')::uuid order by (x->>'product_id')::uuid
 loop
   select * into v_product from public.products where id=v_line.product_id and is_active
     and owner_admin_id is not distinct from v_branch_tenant;
   if not found then raise exception 'Product not found in this business'; end if;
   select quantity into v_stock from public.branch_inventory
   where branch_id=p_branch_id and product_id=v_line.product_id for update;
   if not found then raise exception 'Inventory record missing'; end if;
   select coalesce(sum(r.quantity),0)::integer into v_reserved
   from public.payment_stock_reservations r
   join public.payment_transactions pt on pt.id=r.payment_transaction_id
   where r.branch_id=p_branch_id and r.product_id=v_line.product_id
     and pt.status='pending' and pt.expires_at>now();
   if v_stock-v_reserved < v_line.quantity then raise exception 'Insufficient available stock'; end if;
 end loop;

 for v_item in select value from jsonb_array_elements(p_items) loop
   v_qty := (v_item->>'quantity')::integer;
   if v_qty<=0 then raise exception 'Invalid quantity'; end if;
   select * into v_product from public.products where id=(v_item->>'product_id')::uuid
     and is_active and owner_admin_id is not distinct from v_branch_tenant;
   if not found then raise exception 'Product not found in this business'; end if;
   v_subtotal := v_subtotal+(case when v_currency='KHR' then v_product.selling_price_khr else v_product.selling_price_usd end)*v_qty;
 end loop;
 if p_discount>v_subtotal then raise exception 'Discount exceeds subtotal'; end if;
 v_total:=v_subtotal-p_discount;
 v_invoice:='INV-'||to_char(now(),'YYYYMMDD-HH24MISS')||'-'||upper(substr(gen_random_uuid()::text,1,4));
 insert into public.sales(invoice_no,branch_id,cashier_id,subtotal,discount,total,payment_method,payment_status,currency)
 values(v_invoice,p_branch_id,auth.uid(),v_subtotal,p_discount,v_total,p_payment_method,
   case when lower(p_payment_method)='cash' then 'paid' else 'pending' end,v_currency)
 returning id into v_sale_id;

 for v_item in select value from jsonb_array_elements(p_items) loop
   v_qty:=(v_item->>'quantity')::integer;
   select * into v_product from public.products where id=(v_item->>'product_id')::uuid
     and owner_admin_id is not distinct from v_branch_tenant;
   update public.branch_inventory set quantity=quantity-v_qty,updated_at=now()
   where branch_id=p_branch_id and product_id=v_product.id;
   insert into public.sale_items(sale_id,product_id,product_name,quantity,unit_price,unit_cost)
   values(v_sale_id,v_product.id,v_product.name,v_qty,
     (case when v_currency='KHR' then v_product.selling_price_khr else v_product.selling_price_usd end),
     (case when v_currency='KHR' then v_product.cost_price_khr else v_product.cost_price_usd end));
   insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
   values(p_branch_id,v_product.id,'sale',-v_qty,v_invoice,auth.uid());
 end loop;
 insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
 values(auth.uid(),'pos_checkout','sale',v_sale_id::text,
   jsonb_build_object('invoice',v_invoice,'total',v_total,'branch',p_branch_id));
 return jsonb_build_object('sale_id',v_sale_id,'invoice_no',v_invoice,
   'subtotal',v_subtotal,'discount',p_discount,'total',v_total);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.payment_finalize_verified(p_payment_transaction_id uuid, p_provider_transaction_id text, p_verified_amount numeric, p_verified_currency text, p_provider_bank_name text DEFAULT NULL::text, p_provider_payment_type text DEFAULT NULL::text, p_payer_account_masked text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
 v_payment public.payment_transactions%rowtype;
 v_sale public.sales%rowtype;
 v_reservation record;
 v_has_reservations boolean;
 v_late_payment boolean;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required'; end if;
 if p_payment_transaction_id is null or coalesce(trim(p_provider_transaction_id),'')=''
    or p_verified_amount is null or p_verified_amount<=0
    or upper(coalesce(p_verified_currency,'')) not in ('USD','KHR') then
   raise exception 'Invalid verified payment data';
 end if;
 select * into v_payment from public.payment_transactions
 where id=p_payment_transaction_id for update;
 if not found then raise exception 'Payment transaction not found'; end if;
 if v_payment.status='paid' then
   if v_payment.provider_transaction_id=p_provider_transaction_id then
     return jsonb_build_object('success',true,'already_paid',true,'sale_id',v_payment.sale_id);
   end if;
   raise exception 'Payment already finalized with another transaction';
 end if;
 v_late_payment := v_payment.status in ('cancelled','expired');
 if v_payment.status<>'pending' and not v_late_payment then raise exception 'Payment is not pending'; end if;
 if not v_late_payment and v_payment.expires_at is not null and v_payment.expires_at<now() then
   raise exception 'Payment intent expired';
 end if;
 if round(v_payment.amount,2)<>round(p_verified_amount,2) or v_payment.currency<>upper(p_verified_currency) then
   raise exception 'Verified amount or currency does not match';
 end if;
 select * into v_sale from public.sales where id=v_payment.sale_id for update;
 if not found then raise exception 'Sale not found'; end if;
 if not v_late_payment and v_sale.payment_status<>'pending' then raise exception 'Pending sale not found'; end if;

 select exists(select 1 from public.payment_stock_reservations where payment_transaction_id=p_payment_transaction_id)
 into v_has_reservations;
 if v_has_reservations then
   for v_reservation in
     select r.product_id,r.quantity
     from public.payment_stock_reservations r
     where r.payment_transaction_id=p_payment_transaction_id
     order by r.product_id
   loop
     update public.branch_inventory set quantity=quantity-v_reservation.quantity,updated_at=now()
     where branch_id=v_payment.branch_id and product_id=v_reservation.product_id;
     if not found then raise exception 'Inventory row missing while finalizing paid sale'; end if;
     insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
     values(v_payment.branch_id,v_reservation.product_id,'sale',-v_reservation.quantity,v_sale.invoice_no,v_payment.created_by);
   end loop;
   delete from public.payment_stock_reservations where payment_transaction_id=p_payment_transaction_id;
 elsif v_late_payment then
   -- A verified late ABA payment wins over a cancellation/expiry race.
   -- Re-deduct stock even if it has since gone below zero, because funds were received.
   for v_reservation in
     select product_id,sum(quantity)::integer quantity
     from public.sale_items where sale_id=v_payment.sale_id and product_id is not null
     group by product_id order by product_id
   loop
     update public.branch_inventory set quantity=quantity-v_reservation.quantity,updated_at=now()
     where branch_id=v_payment.branch_id and product_id=v_reservation.product_id;
     if not found then raise exception 'Inventory row missing for verified late payment'; end if;
     insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
     values(v_payment.branch_id,v_reservation.product_id,'sale',-v_reservation.quantity,v_sale.invoice_no,v_payment.created_by);
   end loop;
 end if;

 update public.payment_transactions
 set status='paid',provider_transaction_id=p_provider_transaction_id,
     provider_bank_name=p_provider_bank_name,provider_payment_type=p_provider_payment_type,
     payer_account_masked=p_payer_account_masked,paid_at=now(),finalized_at=now(),updated_at=now()
 where id=p_payment_transaction_id;
 update public.sales set payment_status='paid',voided_at=null,voided_by=null,void_reason=null
 where id=v_payment.sale_id;
 insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
 values(v_payment.created_by,'payment_verified','payment_transaction',p_payment_transaction_id::text,
   jsonb_build_object('provider',v_payment.provider,'provider_transaction_id',p_provider_transaction_id,
     'amount',v_payment.amount,'currency',v_payment.currency,'stock_deducted',v_has_reservations or v_late_payment,
     'late_after_cancel_or_expiry',v_late_payment));
 return jsonb_build_object('success',true,'already_paid',false,'sale_id',v_payment.sale_id,
   'stock_deducted',v_has_reservations or v_late_payment,'late_payment',v_late_payment);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.payment_expire_and_release(p_payment_transaction_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
 v_payment public.payment_transactions%rowtype; v_sale public.sales%rowtype;
 v_line record; v_has_reservations boolean;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required'; end if;
 select * into v_payment from public.payment_transactions where id=p_payment_transaction_id for update;
 if not found then raise exception 'Payment transaction not found'; end if;
 if v_payment.status in ('expired','cancelled','failed') then
   return jsonb_build_object('success',true,'already_released',true);
 end if;
 if v_payment.status='paid' then raise exception 'Paid transaction cannot be released'; end if;
 if v_payment.expires_at is not null and v_payment.expires_at>now() then
   raise exception 'Payment intent has not expired';
 end if;
 select * into v_sale from public.sales where id=v_payment.sale_id for update;
 if found and v_sale.payment_status='pending' then
   select exists(select 1 from public.payment_stock_reservations where payment_transaction_id=p_payment_transaction_id)
   into v_has_reservations;
   if v_has_reservations then
     delete from public.payment_stock_reservations where payment_transaction_id=p_payment_transaction_id;
   else
     -- Legacy pending QR intents already deducted stock at creation; restore only those.
     for v_line in
       select product_id,sum(quantity)::integer quantity from public.sale_items
       where sale_id=v_payment.sale_id and product_id is not null group by product_id order by product_id
     loop
       update public.branch_inventory set quantity=quantity+v_line.quantity,updated_at=now()
       where branch_id=v_payment.branch_id and product_id=v_line.product_id;
       if not found then raise exception 'Inventory row missing while releasing legacy payment hold'; end if;
       insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
       values(v_payment.branch_id,v_line.product_id,'payment_release',v_line.quantity,v_sale.invoice_no,v_payment.created_by);
     end loop;
   end if;
   update public.sales set payment_status='void',voided_at=now(),void_reason='Payment expired'
   where id=v_payment.sale_id and payment_status='pending';
 end if;
 update public.payment_transactions set status='expired',updated_at=now()
 where id=p_payment_transaction_id and status='pending';
 return jsonb_build_object('success',true,'already_released',false,'stock_reservation_released',true);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.payment_cancel_pending(p_payment_transaction_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
 v_payment public.payment_transactions%rowtype; v_sale public.sales%rowtype;
 v_line record; v_has_reservations boolean;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required'; end if;
 select * into v_payment from public.payment_transactions where id=p_payment_transaction_id for update;
 if not found then raise exception 'Payment transaction not found'; end if;
 if v_payment.status='paid' then return jsonb_build_object('success',false,'paid',true,'status','paid'); end if;
 if v_payment.status in ('expired','cancelled','failed') then
   return jsonb_build_object('success',true,'already_released',true,'status',v_payment.status);
 end if;
 if v_payment.status<>'pending' then raise exception 'Payment is not pending'; end if;
 select * into v_sale from public.sales where id=v_payment.sale_id for update;
 if found and v_sale.payment_status='pending' then
   select exists(select 1 from public.payment_stock_reservations where payment_transaction_id=p_payment_transaction_id)
   into v_has_reservations;
   if v_has_reservations then
     delete from public.payment_stock_reservations where payment_transaction_id=p_payment_transaction_id;
   else
     for v_line in
       select product_id,sum(quantity)::integer quantity from public.sale_items
       where sale_id=v_payment.sale_id and product_id is not null group by product_id order by product_id
     loop
       update public.branch_inventory set quantity=quantity+v_line.quantity,updated_at=now()
       where branch_id=v_payment.branch_id and product_id=v_line.product_id;
       if not found then raise exception 'Inventory row missing while releasing legacy payment hold'; end if;
       insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
       values(v_payment.branch_id,v_line.product_id,'payment_release',v_line.quantity,v_sale.invoice_no,v_payment.created_by);
     end loop;
   end if;
   update public.sales set payment_status='void',voided_at=now(),void_reason='Payment cancelled by cashier'
   where id=v_payment.sale_id and payment_status='pending';
 end if;
 update public.payment_transactions set status='cancelled',updated_at=now()
 where id=p_payment_transaction_id and status='pending';
 return jsonb_build_object('success',true,'already_released',false,'status','cancelled','stock_reservation_released',true);
end;
$function$
;
