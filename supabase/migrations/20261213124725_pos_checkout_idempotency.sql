-- Phase 1: make standard POS checkout retry-safe with a caller-supplied idempotency key.
-- The legacy 5-argument RPC remains compatible and forwards with a fresh key.

CREATE TABLE IF NOT EXISTS private.pos_checkout_idempotency (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idempotency_key uuid NOT NULL,
  branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  request_hash text NOT NULL,
  sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS pos_checkout_idempotency_created_at_idx ON private.pos_checkout_idempotency(created_at);
REVOKE ALL ON TABLE private.pos_checkout_idempotency FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pos_checkout(p_branch_id uuid,p_payment_method text,p_items jsonb,p_discount numeric,p_currency text,p_idempotency_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $function$
declare
 v_user_id uuid:=auth.uid(); v_sale_id uuid; v_invoice text; v_subtotal numeric(14,2):=0; v_total numeric(14,2);
 v_item jsonb; v_product public.products%rowtype; v_qty integer; v_branch_tenant uuid;
 v_currency text:=upper(coalesce(p_currency,'USD')); v_payment_method text:=lower(trim(coalesce(p_payment_method,'')));
 v_line record; v_stock integer; v_reserved integer; v_normalized_items jsonb; v_request_hash text;
 v_existing_hash text; v_existing_response jsonb; v_payment_status text; v_response jsonb;
begin
 if v_user_id is null or not public.is_active_user() then raise exception 'Unauthorized'; end if;
 if not public.has_permission('pos.use') then raise exception 'POS permission required'; end if;
 if not public.can_access_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
 select owner_admin_id into v_branch_tenant from public.branches where id=p_branch_id;
 if not found then raise exception 'Branch not found'; end if;
 if (public.is_owner_user() and v_branch_tenant is not null)
    or (public.is_active_admin_user() and v_branch_tenant is distinct from v_user_id) then
   raise exception 'Business tenant access denied';
 end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Cart is empty'; end if;
 if p_idempotency_key is null then raise exception 'Checkout idempotency key is required'; end if;
 if v_currency not in ('USD','KHR') then raise exception 'Unsupported currency'; end if;
 if v_payment_method not in ('cash','khqr','bank transfer','card') then raise exception 'Unsupported payment method'; end if;
 if p_discount is null or p_discount<0 then raise exception 'Invalid discount'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('product_id',x.product_id,'quantity',x.quantity) order by x.product_id),'[]'::jsonb)
 into v_normalized_items
 from (
   select (entry->>'product_id')::uuid as product_id,sum((entry->>'quantity')::integer)::integer as quantity
   from jsonb_array_elements(p_items) as items(entry)
   group by (entry->>'product_id')::uuid
 ) x;
 v_request_hash:=md5(jsonb_build_object('branch_id',p_branch_id,'payment_method',v_payment_method,'currency',v_currency,'discount',p_discount,'items',v_normalized_items)::text);
 perform pg_advisory_xact_lock(hashtextextended(v_user_id::text||':'||p_idempotency_key::text,0));
 select request_hash,response into v_existing_hash,v_existing_response
 from private.pos_checkout_idempotency where user_id=v_user_id and idempotency_key=p_idempotency_key for update;
 if found then
   if v_existing_hash is distinct from v_request_hash then raise exception 'Checkout idempotency key was already used for a different request'; end if;
   return v_existing_response||jsonb_build_object('idempotent_replay',true);
 end if;
 for v_line in
   select (x->>'product_id')::uuid as product_id,sum((x->>'quantity')::integer)::integer as quantity
   from jsonb_array_elements(p_items) x group by (x->>'product_id')::uuid order by (x->>'product_id')::uuid
 loop
   select * into v_product from public.products where id=v_line.product_id and is_active and owner_admin_id is not distinct from v_branch_tenant;
   if not found then raise exception 'Product not found in this business'; end if;
   select quantity into v_stock from public.branch_inventory where branch_id=p_branch_id and product_id=v_line.product_id for update;
   if not found then raise exception 'Inventory record missing'; end if;
   select coalesce(sum(r.quantity),0)::integer into v_reserved from public.payment_stock_reservations r
   join public.payment_transactions pt on pt.id=r.payment_transaction_id
   where r.branch_id=p_branch_id and r.product_id=v_line.product_id and pt.status='pending' and pt.expires_at>now();
   if v_stock-v_reserved<v_line.quantity then raise exception 'Insufficient available stock'; end if;
 end loop;
 for v_item in select value from jsonb_array_elements(p_items) loop
   v_qty:=(v_item->>'quantity')::integer; if v_qty<=0 then raise exception 'Invalid quantity'; end if;
   select * into v_product from public.products where id=(v_item->>'product_id')::uuid and is_active and owner_admin_id is not distinct from v_branch_tenant;
   if not found then raise exception 'Product not found in this business'; end if;
   v_subtotal:=v_subtotal+(case when v_currency='KHR' then v_product.selling_price_khr else v_product.selling_price_usd end)*v_qty;
 end loop;
 if p_discount>v_subtotal then raise exception 'Discount exceeds subtotal'; end if;
 v_total:=v_subtotal-p_discount;
 v_invoice:='INV-'||to_char(now(),'YYYYMMDD-HH24MISS')||'-'||upper(substr(gen_random_uuid()::text,1,4));
 v_payment_status:=case when v_payment_method='cash' then 'paid' else 'pending' end;
 insert into public.sales(invoice_no,branch_id,cashier_id,subtotal,discount,total,payment_method,payment_status,currency)
 values(v_invoice,p_branch_id,v_user_id,v_subtotal,p_discount,v_total,v_payment_method,v_payment_status,v_currency) returning id into v_sale_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
   v_qty:=(v_item->>'quantity')::integer;
   select * into v_product from public.products where id=(v_item->>'product_id')::uuid and owner_admin_id is not distinct from v_branch_tenant;
   update public.branch_inventory set quantity=quantity-v_qty,updated_at=now() where branch_id=p_branch_id and product_id=v_product.id;
   insert into public.sale_items(sale_id,product_id,product_name,quantity,unit_price,unit_cost)
   values(v_sale_id,v_product.id,v_product.name,v_qty,(case when v_currency='KHR' then v_product.selling_price_khr else v_product.selling_price_usd end),(case when v_currency='KHR' then v_product.cost_price_khr else v_product.cost_price_usd end));
   insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
   values(p_branch_id,v_product.id,'sale',-v_qty,v_invoice,v_user_id);
 end loop;
 insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
 values(v_user_id,'pos_checkout','sale',v_sale_id::text,jsonb_build_object('invoice',v_invoice,'total',v_total,'branch',p_branch_id));
 v_response:=jsonb_build_object('sale_id',v_sale_id,'invoice_no',v_invoice,'subtotal',v_subtotal,'discount',p_discount,'total',v_total,'payment_status',v_payment_status,'idempotent_replay',false);
 insert into private.pos_checkout_idempotency(user_id,idempotency_key,branch_id,request_hash,sale_id,response)
 values(v_user_id,p_idempotency_key,p_branch_id,v_request_hash,v_sale_id,v_response);
 return v_response;
end;
$function$;

CREATE OR REPLACE FUNCTION public.pos_checkout(p_branch_id uuid,p_payment_method text,p_items jsonb,p_discount numeric DEFAULT 0,p_currency text DEFAULT 'USD'::text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $function$
begin
 return public.pos_checkout(p_branch_id,p_payment_method,p_items,p_discount,p_currency,gen_random_uuid());
end;
$function$;

REVOKE ALL ON FUNCTION public.pos_checkout(uuid,text,jsonb,numeric,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pos_checkout(uuid,text,jsonb,numeric,text,uuid) TO authenticated;
