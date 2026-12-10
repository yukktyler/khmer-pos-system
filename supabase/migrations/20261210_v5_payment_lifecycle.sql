-- YUKK POS v5.4.1 — atomic payment lifecycle
-- Creates pending sales and reserves stock in one DB transaction.
-- Only trusted service-role code may finalize or expire a payment.

alter table public.payment_transactions
  add column if not exists exchange_rate numeric(14,4),
  add column if not exists finalized_at timestamptz;

create or replace function public.pos_create_payment_intent(
  p_branch_id uuid,
  p_payment_method text,
  p_provider text,
  p_currency text,
  p_items jsonb,
  p_discount numeric default 0
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_sale_id uuid;
  v_payment_id uuid;
  v_invoice text;
  v_subtotal numeric(14,2) := 0;
  v_total numeric(14,2);
  v_payment_amount numeric(14,2);
  v_exchange_rate numeric(14,4) := 4100;
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty integer;
  v_method text := lower(trim(p_payment_method));
  v_provider text := lower(trim(p_provider));
  v_currency text := upper(trim(p_currency));
  v_order_ref text;
begin
  if v_user_id is null or not public.is_active_user() then
    raise exception 'Unauthorized';
  end if;

  select lower(role) into v_role
  from public.profiles where id = v_user_id and is_active = true;

  if v_role <> 'owner' and not exists (
    select 1 from public.user_branches
    where user_id = v_user_id and branch_id = p_branch_id
  ) then
    raise exception 'Branch access denied';
  end if;

  if v_role not in ('owner','admin') and not exists (
    select 1 from public.user_permissions
    where user_id = v_user_id and permission_key = 'pos.use' and enabled = true
  ) then
    raise exception 'POS permission required';
  end if;

  if not (
    (v_provider = 'aba_payway' and v_method = 'aba payway') or
    (v_provider = 'bakong_direct' and v_method = 'khqr')
  ) then
    raise exception 'Payment provider and method do not match';
  end if;

  if v_currency not in ('USD','KHR') then
    raise exception 'Unsupported payment currency';
  end if;

  if v_currency = 'KHR' then
    select numeric_value into v_exchange_rate
    from public.app_settings where setting_key = 'usd_khr_rate';
    if v_exchange_rate is null or v_exchange_rate < 1 or v_exchange_rate > 1000000 then
      v_exchange_rate := 4100;
    end if;
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Cart is empty';
  end if;
  if p_discount is null or p_discount < 0 then
    raise exception 'Invalid discount';
  end if;

  -- Lock inventory rows and calculate totals from trusted database prices.
  for v_item in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'product_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
      raise exception 'Invalid product';
    end if;
    if coalesce(v_item->>'quantity','') !~ '^[1-9][0-9]*$' then
      raise exception 'Invalid quantity';
    end if;
    v_qty := (v_item->>'quantity')::integer;
    if v_qty > 10000 then raise exception 'Quantity too large'; end if;

    select * into v_product
    from public.products
    where id = (v_item->>'product_id')::uuid and is_active;
    if not found then raise exception 'Product not found'; end if;

    perform 1 from public.branch_inventory
    where branch_id = p_branch_id and product_id = v_product.id
    for update;
    if not found then raise exception 'Inventory record missing'; end if;

    if (select quantity from public.branch_inventory
        where branch_id = p_branch_id and product_id = v_product.id) < v_qty then
      raise exception 'Insufficient stock';
    end if;

    v_subtotal := v_subtotal + (v_product.selling_price * v_qty);
  end loop;

  if p_discount > v_subtotal then raise exception 'Discount exceeds subtotal'; end if;
  v_total := v_subtotal - p_discount;
  if v_total <= 0 then raise exception 'Payment total must be greater than zero'; end if;

  v_payment_amount := case
    when v_currency = 'KHR' then round(v_total * v_exchange_rate, 0)
    else round(v_total, 2)
  end;

  v_invoice := 'INV-' || to_char(now(),'YYYYMMDD-HH24MISS') || '-' ||
    upper(substr(gen_random_uuid()::text,1,6));
  v_order_ref := 'YUKK-' || upper(replace(gen_random_uuid()::text,'-',''));

  insert into public.sales(
    invoice_no, branch_id, cashier_id, subtotal, discount, total,
    payment_method, payment_status
  ) values (
    v_invoice, p_branch_id, v_user_id, v_subtotal, p_discount, v_total,
    v_method, 'pending'
  ) returning id into v_sale_id;

  -- Stock is held by reducing available quantity until paid or expired.
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from public.products
    where id = (v_item->>'product_id')::uuid;

    update public.branch_inventory
    set quantity = quantity - v_qty, updated_at = now()
    where branch_id = p_branch_id and product_id = v_product.id;

    insert into public.sale_items(
      sale_id, product_id, product_name, quantity, unit_price, unit_cost
    ) values (
      v_sale_id, v_product.id, v_product.name, v_qty,
      v_product.selling_price, v_product.cost_price
    );

    insert into public.stock_movements(
      branch_id, product_id, movement_type, quantity_delta, reference, created_by
    ) values (
      p_branch_id, v_product.id, 'payment_hold', -v_qty, v_invoice, v_user_id
    );
  end loop;

  insert into public.payment_transactions(
    branch_id, sale_id, provider, currency, amount, status,
    order_reference, expires_at, created_by, exchange_rate
  ) values (
    p_branch_id, v_sale_id, v_provider, v_currency, v_payment_amount, 'pending',
    v_order_ref, now() + interval '10 minutes', v_user_id, v_exchange_rate
  ) returning id into v_payment_id;

  insert into public.activity_logs(user_id, action, entity, entity_id, metadata)
  values (
    v_user_id, 'payment_intent_created', 'payment_transaction', v_payment_id::text,
    jsonb_build_object('invoice_no',v_invoice,'provider',v_provider,
      'currency',v_currency,'amount',v_payment_amount,'branch_id',p_branch_id)
  );

  return jsonb_build_object(
    'payment_transaction_id',v_payment_id,
    'sale_id',v_sale_id,
    'invoice_no',v_invoice,
    'order_reference',v_order_ref,
    'provider',v_provider,
    'currency',v_currency,
    'amount',v_payment_amount,
    'expires_at',now() + interval '10 minutes'
  );
end;
$$;

revoke all on function public.pos_create_payment_intent(uuid,text,text,text,jsonb,numeric) from public;
grant execute on function public.pos_create_payment_intent(uuid,text,text,text,jsonb,numeric) to authenticated;

create or replace function public.payment_finalize_verified(
  p_payment_transaction_id uuid,
  p_provider_transaction_id text,
  p_verified_amount numeric,
  p_verified_currency text,
  p_provider_bank_name text default null,
  p_provider_payment_type text default null,
  p_payer_account_masked text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payment_transactions%rowtype;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if p_payment_transaction_id is null or
     coalesce(trim(p_provider_transaction_id),'') = '' or
     p_verified_amount is null or p_verified_amount <= 0 or
     upper(coalesce(p_verified_currency,'')) not in ('USD','KHR') then
    raise exception 'Invalid verified payment data';
  end if;

  select * into v_payment
  from public.payment_transactions
  where id = p_payment_transaction_id
  for update;
  if not found then raise exception 'Payment transaction not found'; end if;

  if v_payment.status = 'paid' then
    if v_payment.provider_transaction_id = p_provider_transaction_id then
      return jsonb_build_object('success',true,'already_paid',true,'sale_id',v_payment.sale_id);
    end if;
    raise exception 'Payment already finalized with another transaction';
  end if;

  if v_payment.status <> 'pending' then raise exception 'Payment is not pending'; end if;
  if v_payment.expires_at is not null and v_payment.expires_at < now() then
    raise exception 'Payment intent expired';
  end if;
  if round(v_payment.amount,2) <> round(p_verified_amount,2) or
     v_payment.currency <> upper(p_verified_currency) then
    raise exception 'Verified amount or currency does not match';
  end if;

  update public.payment_transactions
  set status = 'paid',
      provider_transaction_id = p_provider_transaction_id,
      provider_bank_name = p_provider_bank_name,
      provider_payment_type = p_provider_payment_type,
      payer_account_masked = p_payer_account_masked,
      paid_at = now(), finalized_at = now(), updated_at = now()
  where id = p_payment_transaction_id;

  update public.sales set payment_status = 'paid'
  where id = v_payment.sale_id and payment_status = 'pending';

  insert into public.activity_logs(user_id, action, entity, entity_id, metadata)
  values (
    v_payment.created_by, 'payment_verified', 'payment_transaction',
    p_payment_transaction_id::text,
    jsonb_build_object('provider',v_payment.provider,
      'provider_transaction_id',p_provider_transaction_id,
      'amount',v_payment.amount,'currency',v_payment.currency)
  );

  return jsonb_build_object('success',true,'already_paid',false,'sale_id',v_payment.sale_id);
end;
$$;
revoke all on function public.payment_finalize_verified(uuid,text,numeric,text,text,text,text) from public;
grant execute on function public.payment_finalize_verified(uuid,text,numeric,text,text,text,text) to service_role;

create or replace function public.payment_expire_and_release(
  p_payment_transaction_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payment_transactions%rowtype;
  v_sale public.sales%rowtype;
  v_line record;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Service role required';
  end if;

  select * into v_payment
  from public.payment_transactions
  where id = p_payment_transaction_id
  for update;
  if not found then raise exception 'Payment transaction not found'; end if;

  if v_payment.status in ('expired','cancelled','failed') then
    return jsonb_build_object('success',true,'already_released',true);
  end if;
  if v_payment.status = 'paid' then raise exception 'Paid transaction cannot be released'; end if;
  if v_payment.expires_at is not null and v_payment.expires_at > now() then
    raise exception 'Payment intent has not expired';
  end if;

  select * into v_sale from public.sales where id = v_payment.sale_id for update;
  if found and v_sale.payment_status = 'pending' then
    for v_line in
      select product_id, sum(quantity)::integer as quantity
      from public.sale_items
      where sale_id = v_payment.sale_id and product_id is not null
      group by product_id
    loop
      update public.branch_inventory
      set quantity = quantity + v_line.quantity, updated_at = now()
      where branch_id = v_payment.branch_id and product_id = v_line.product_id;

      insert into public.stock_movements(
        branch_id, product_id, movement_type, quantity_delta, reference, created_by
      ) values (
        v_payment.branch_id, v_line.product_id, 'payment_release',
        v_line.quantity, v_sale.invoice_no, v_payment.created_by
      );
    end loop;

    update public.sales set payment_status = 'void'
    where id = v_payment.sale_id and payment_status = 'pending';
  end if;

  update public.payment_transactions
  set status = 'expired', updated_at = now()
  where id = p_payment_transaction_id and status = 'pending';

  return jsonb_build_object('success',true,'already_released',false);
end;
$$;
revoke all on function public.payment_expire_and_release(uuid) from public;
grant execute on function public.payment_expire_and_release(uuid) to service_role;
