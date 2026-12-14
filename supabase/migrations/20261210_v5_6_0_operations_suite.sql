-- YUKK POS V5.6.0 — Customers, suppliers, purchasing, returns and cashier shifts
-- Additive schema. Existing sales and inventory are preserved.

create table if not exists public.customers (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id) on delete cascade,
 name text not null,
 phone text,
 email text,
 address text,
 note text,
 created_at timestamptz not null default now(),
 created_by uuid references public.profiles(id) on delete set null
);
create index if not exists customers_branch_idx on public.customers(branch_id);

create table if not exists public.suppliers (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id) on delete cascade,
 name text not null,
 phone text,
 email text,
 address text,
 note text,
 created_at timestamptz not null default now(),
 created_by uuid references public.profiles(id) on delete set null
);
create index if not exists suppliers_branch_idx on public.suppliers(branch_id);

create table if not exists public.purchase_orders (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id) on delete cascade,
 supplier_id uuid references public.suppliers(id) on delete set null,
 reference_no text not null,
 status text not null default 'received' check(status in ('received','cancelled')),
 subtotal numeric(14,2) not null default 0 check(subtotal >= 0),
 note text,
 created_by uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now(),
 unique(branch_id,reference_no)
);
create table if not exists public.purchase_items (
 id uuid primary key default gen_random_uuid(),
 purchase_id uuid not null references public.purchase_orders(id) on delete cascade,
 product_id uuid references public.products(id) on delete set null,
 product_name text not null,
 quantity integer not null check(quantity > 0),
 unit_cost numeric(14,2) not null check(unit_cost >= 0),
 line_total numeric(14,2) not null check(line_total >= 0)
);
create index if not exists purchase_orders_branch_date_idx on public.purchase_orders(branch_id,created_at desc);

create table if not exists public.sale_returns (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id) on delete cascade,
 sale_id uuid not null references public.sales(id) on delete restrict,
 reference_no text not null,
 reason text,
 refund_method text not null default 'cash',
 total numeric(14,2) not null default 0 check(total >= 0),
 created_by uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now(),
 unique(branch_id,reference_no)
);
create table if not exists public.sale_return_items (
 id uuid primary key default gen_random_uuid(),
 return_id uuid not null references public.sale_returns(id) on delete cascade,
 sale_item_id uuid not null references public.sale_items(id) on delete restrict,
 product_id uuid references public.products(id) on delete set null,
 product_name text not null,
 quantity integer not null check(quantity > 0),
 unit_price numeric(14,2) not null check(unit_price >= 0),
 line_total numeric(14,2) not null check(line_total >= 0)
);
create index if not exists sale_returns_branch_date_idx on public.sale_returns(branch_id,created_at desc);

create table if not exists public.cashier_shifts (
 id uuid primary key default gen_random_uuid(),
 branch_id uuid not null references public.branches(id) on delete cascade,
 cashier_id uuid not null references public.profiles(id) on delete restrict,
 opening_cash numeric(14,2) not null default 0 check(opening_cash >= 0),
 closing_cash numeric(14,2),
 expected_cash numeric(14,2),
 variance numeric(14,2),
 status text not null default 'open' check(status in ('open','closed')),
 note text,
 opened_at timestamptz not null default now(),
 closed_at timestamptz
);
create unique index if not exists cashier_one_open_shift_idx
 on public.cashier_shifts(cashier_id,branch_id) where status='open';
create index if not exists cashier_shifts_branch_date_idx on public.cashier_shifts(branch_id,opened_at desc);

create or replace function public.yukk_can_operate_branch(p_branch_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
 select exists(
  select 1 from public.branches b
  where b.id=p_branch_id
   and public.can_access_branch(b.id)
   and (
    (public.is_owner_user() and b.owner_admin_id is null)
    or (public.is_active_admin_user() and b.owner_admin_id=auth.uid())
    or (public.is_active_cashier_user() and exists(
      select 1 from public.user_branches ub
      where ub.user_id=auth.uid() and ub.branch_id=b.id
    ))
   )
 );
$$;

alter table public.customers enable row level security;
alter table public.suppliers enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_items enable row level security;
alter table public.sale_returns enable row level security;
alter table public.sale_return_items enable row level security;
alter table public.cashier_shifts enable row level security;

drop policy if exists customers_branch_read on public.customers;
create policy customers_branch_read on public.customers for select to authenticated
using (public.yukk_can_operate_branch(branch_id) and public.has_permission('customers.view'));
drop policy if exists suppliers_branch_read on public.suppliers;
create policy suppliers_branch_read on public.suppliers for select to authenticated
using (public.yukk_can_operate_branch(branch_id) and public.has_permission('suppliers.view'));
drop policy if exists purchase_orders_branch_read on public.purchase_orders;
create policy purchase_orders_branch_read on public.purchase_orders for select to authenticated
using (public.yukk_can_operate_branch(branch_id) and public.has_permission('purchases.view'));
drop policy if exists purchase_items_branch_read on public.purchase_items;
create policy purchase_items_branch_read on public.purchase_items for select to authenticated
using (exists(select 1 from public.purchase_orders p where p.id=purchase_id and public.yukk_can_operate_branch(p.branch_id) and public.has_permission('purchases.view')));
drop policy if exists sale_returns_branch_read on public.sale_returns;
create policy sale_returns_branch_read on public.sale_returns for select to authenticated
using (public.yukk_can_operate_branch(branch_id) and public.has_permission('returns.view'));
drop policy if exists sale_return_items_branch_read on public.sale_return_items;
create policy sale_return_items_branch_read on public.sale_return_items for select to authenticated
using (exists(select 1 from public.sale_returns r where r.id=return_id and public.yukk_can_operate_branch(r.branch_id) and public.has_permission('returns.view')));
drop policy if exists cashier_shifts_branch_read on public.cashier_shifts;
create policy cashier_shifts_branch_read on public.cashier_shifts for select to authenticated
using (public.yukk_can_operate_branch(branch_id) and (cashier_id=auth.uid() or public.has_permission('shifts.view')));

-- All writes happen through validated RPCs; no direct client table writes.
revoke insert, update, delete on public.customers,public.suppliers,public.purchase_orders,public.purchase_items,public.sale_returns,public.sale_return_items,public.cashier_shifts from authenticated;
grant select on public.customers,public.suppliers,public.purchase_orders,public.purchase_items,public.sale_returns,public.sale_return_items,public.cashier_shifts to authenticated;

create or replace function public.yukk_upsert_contact(
 p_kind text,p_id uuid,p_branch_id uuid,p_name text,p_phone text default null,
 p_email text default null,p_address text default null,p_note text default null
) returns uuid language plpgsql security definer set search_path=public
as $$
declare v_id uuid; v_table text;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.yukk_can_operate_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
 if p_kind='customer' then
   if not public.has_permission('customers.manage') then raise exception 'Customer management permission required'; end if;
   if p_id is null then
    insert into public.customers(branch_id,name,phone,email,address,note,created_by) values(p_branch_id,trim(p_name),p_phone,p_email,p_address,p_note,auth.uid()) returning id into v_id;
   else update public.customers set name=trim(p_name),phone=p_phone,email=p_email,address=p_address,note=p_note where id=p_id and branch_id=p_branch_id returning id into v_id; end if;
 elsif p_kind='supplier' then
   if not public.has_permission('suppliers.manage') then raise exception 'Supplier management permission required'; end if;
   if p_id is null then
    insert into public.suppliers(branch_id,name,phone,email,address,note,created_by) values(p_branch_id,trim(p_name),p_phone,p_email,p_address,p_note,auth.uid()) returning id into v_id;
   else update public.suppliers set name=trim(p_name),phone=p_phone,email=p_email,address=p_address,note=p_note where id=p_id and branch_id=p_branch_id returning id into v_id; end if;
 else raise exception 'Unknown contact type'; end if;
 if coalesce(trim(p_name),'')='' then raise exception 'Name is required'; end if;
 if v_id is null then raise exception 'Record not found'; end if;
 return v_id;
end;
$$;

create or replace function public.yukk_receive_purchase(
 p_branch_id uuid,p_supplier_id uuid,p_reference_no text,p_note text,p_items jsonb
) returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_tenant uuid; v_item jsonb; v_product public.products%rowtype;
 v_purchase uuid; v_purchase_ref text; v_qty integer; v_cost numeric; v_total numeric:=0;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.has_permission('purchases.manage') then raise exception 'Purchase permission required'; end if;
 if not public.yukk_can_operate_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
 select owner_admin_id into v_tenant from public.branches where id=p_branch_id;
 if p_supplier_id is not null and not exists(select 1 from public.suppliers where id=p_supplier_id and branch_id=p_branch_id) then raise exception 'Supplier is not assigned to this branch'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Purchase items required'; end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
  v_qty:=(v_item->>'quantity')::integer; v_cost:=(v_item->>'unit_cost')::numeric;
  select * into v_product from public.products where id=(v_item->>'product_id')::uuid and owner_admin_id is not distinct from v_tenant and is_active;
  if not found then raise exception 'Product not found in this business'; end if;
  if v_qty<=0 or v_cost<0 then raise exception 'Invalid purchase quantity or cost'; end if;
  v_total:=v_total+v_qty*v_cost;
 end loop;
 v_purchase_ref:=coalesce(nullif(trim(p_reference_no),''),'PO-'||upper(substr(gen_random_uuid()::text,1,8)));
 insert into public.purchase_orders(branch_id,supplier_id,reference_no,note,subtotal,created_by)
 values(p_branch_id,p_supplier_id,v_purchase_ref,p_note,v_total,auth.uid())
 returning id into v_purchase;
 for v_item in select value from jsonb_array_elements(p_items) loop
  v_qty:=(v_item->>'quantity')::integer; v_cost:=(v_item->>'unit_cost')::numeric;
  select * into v_product from public.products where id=(v_item->>'product_id')::uuid and owner_admin_id is not distinct from v_tenant;
  insert into public.purchase_items(purchase_id,product_id,product_name,quantity,unit_cost,line_total)
  values(v_purchase,v_product.id,v_product.name,v_qty,v_cost,v_qty*v_cost);
  insert into public.branch_inventory(branch_id,product_id,quantity)
  values(p_branch_id,v_product.id,v_qty)
  on conflict(branch_id,product_id) do update set quantity=public.branch_inventory.quantity+excluded.quantity,updated_at=now();
  update public.products set cost_price=v_cost where id=v_product.id and owner_admin_id is not distinct from v_tenant;
  insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
  values(p_branch_id,v_product.id,'purchase_receive',v_qty,'Purchase '||v_purchase_ref,auth.uid());
 end loop;
 return jsonb_build_object('success',true,'purchase_id',v_purchase,'total',v_total);
end;
$$;

create or replace function public.yukk_create_sale_return(
 p_branch_id uuid,p_sale_id uuid,p_reason text,p_refund_method text,p_items jsonb
) returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_sale public.sales%rowtype; v_line public.sale_items%rowtype;
 v_item jsonb; v_qty integer; v_previously integer; v_total numeric:=0;
 v_return uuid; v_ref text; v_tenant uuid; v_net_unit numeric;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.has_permission('returns.manage') then raise exception 'Return permission required'; end if;
 if lower(coalesce(p_refund_method,'')) not in ('cash','bank transfer','card','khqr') then raise exception 'Unsupported refund method'; end if;
 if not public.yukk_can_operate_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
 select * into v_sale from public.sales where id=p_sale_id and branch_id=p_branch_id for update;
 if not found or v_sale.payment_status not in ('paid','refunded') then raise exception 'Only paid sales can be returned'; end if;
 select owner_admin_id into v_tenant from public.branches where id=p_branch_id;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Return items required'; end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
  select * into v_line from public.sale_items where id=(v_item->>'sale_item_id')::uuid and sale_id=p_sale_id;
  if not found then raise exception 'Sale item not found'; end if;
  v_qty:=(v_item->>'quantity')::integer;
  if v_qty<=0 then raise exception 'Invalid return quantity'; end if;
  select coalesce(sum(ri.quantity),0) into v_previously from public.sale_return_items ri join public.sale_returns r on r.id=ri.return_id where ri.sale_item_id=v_line.id;
  if v_previously+v_qty>v_line.quantity then raise exception 'Return quantity exceeds sold quantity'; end if;
  v_net_unit:=case when coalesce(v_sale.subtotal,0)>0 then v_line.unit_price*(v_sale.total/v_sale.subtotal) else 0 end;
  v_total:=v_total+v_qty*v_net_unit;
 end loop;
 v_ref:='RET-'||upper(substr(gen_random_uuid()::text,1,10));
 insert into public.sale_returns(branch_id,sale_id,reference_no,reason,refund_method,total,created_by)
 values(p_branch_id,p_sale_id,v_ref,p_reason,p_refund_method,v_total,auth.uid()) returning id into v_return;
 for v_item in select value from jsonb_array_elements(p_items) loop
  select * into v_line from public.sale_items where id=(v_item->>'sale_item_id')::uuid and sale_id=p_sale_id;
  v_qty:=(v_item->>'quantity')::integer;
  v_net_unit:=case when coalesce(v_sale.subtotal,0)>0 then v_line.unit_price*(v_sale.total/v_sale.subtotal) else 0 end;
  insert into public.sale_return_items(return_id,sale_item_id,product_id,product_name,quantity,unit_price,line_total)
  values(v_return,v_line.id,v_line.product_id,v_line.product_name,v_qty,v_net_unit,v_qty*v_net_unit);
  if v_line.product_id is not null then
   update public.branch_inventory set quantity=quantity+v_qty,updated_at=now() where branch_id=p_branch_id and product_id=v_line.product_id;
   insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
   values(p_branch_id,v_line.product_id,'sale_return',v_qty,v_ref,auth.uid());
  end if;
 end loop;
 if not exists(select 1 from public.sale_items si where si.sale_id=p_sale_id and
   coalesce((select sum(ri.quantity) from public.sale_return_items ri join public.sale_returns rr on rr.id=ri.return_id where ri.sale_item_id=si.id),0)<si.quantity) then
   update public.sales set payment_status='refunded' where id=p_sale_id;
 end if;
 return jsonb_build_object('success',true,'return_id',v_return,'reference_no',v_ref,'total',v_total);
end;
$$;

create or replace function public.yukk_open_cashier_shift(p_branch_id uuid,p_opening_cash numeric,p_note text default null)
returns uuid language plpgsql security definer set search_path=public
as $$
declare v_id uuid;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.has_permission('shifts.manage') then raise exception 'Shift permission required'; end if;
 if not public.yukk_can_operate_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
 if p_opening_cash<0 then raise exception 'Opening cash cannot be negative'; end if;
 insert into public.cashier_shifts(branch_id,cashier_id,opening_cash,note)
 values(p_branch_id,auth.uid(),p_opening_cash,p_note) returning id into v_id;
 return v_id;
end;
$$;

create or replace function public.yukk_close_cashier_shift(p_shift_id uuid,p_closing_cash numeric,p_note text default null)
returns jsonb language plpgsql security definer set search_path=public
as $$
declare v_shift public.cashier_shifts%rowtype; v_expected numeric;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 select * into v_shift from public.cashier_shifts where id=p_shift_id and status='open' and (cashier_id=auth.uid() or public.has_permission('shifts.manage')) for update;
 if not found then raise exception 'Open shift not found or access denied'; end if;
 if not public.yukk_can_operate_branch(v_shift.branch_id) then raise exception 'Branch access denied'; end if;
 if p_closing_cash<0 then raise exception 'Closing cash cannot be negative'; end if;
 select v_shift.opening_cash
   + coalesce((select sum(s.total) from public.sales s where s.branch_id=v_shift.branch_id and s.cashier_id=v_shift.cashier_id and lower(s.payment_method)='cash' and s.payment_status in ('paid','refunded') and s.created_at between v_shift.opened_at and now()),0)
   - coalesce((select sum(r.total) from public.sale_returns r join public.sales s on s.id=r.sale_id where r.branch_id=v_shift.branch_id and s.cashier_id=v_shift.cashier_id and lower(r.refund_method)='cash' and r.created_at between v_shift.opened_at and now()),0)
 into v_expected;
 update public.cashier_shifts set closing_cash=p_closing_cash,expected_cash=v_expected,
 variance=p_closing_cash-v_expected,status='closed',closed_at=now(),note=coalesce(p_note,note)
 where id=p_shift_id;
 return jsonb_build_object('expected_cash',v_expected,'closing_cash',p_closing_cash,'variance',p_closing_cash-v_expected);
end;
$$;

-- Add new permission keys while retaining existing roles and overrides.
create or replace function public.has_permission(p_key text)
returns boolean language plpgsql stable security definer set search_path=public
as $$
declare v_role text; v_enabled boolean;
begin
 select role into v_role from public.profiles where id=auth.uid() and is_active=true;
 if v_role is null then return false; end if;
 if v_role='owner' then return true; end if;
 if p_key in ('customers.view','suppliers.view','purchases.view','returns.view','shifts.view')
    and exists(select 1 from public.user_permissions where user_id=auth.uid()
      and permission_key=replace(p_key,'.view','.manage') and enabled=true) then
   return true;
 end if;
 select enabled into v_enabled from public.user_permissions where user_id=auth.uid() and permission_key=p_key;
 if found then return coalesce(v_enabled,false); end if;
 if v_role='admin' then return p_key in (
  'dashboard.view','pos.use','products.view','products.manage','inventory.view','inventory.adjust','inventory.transfer',
  'sales.view','reports.view','branches.manage','staff.manage','settings.manage','finance.view',
  'customers.view','customers.manage','suppliers.view','suppliers.manage','purchases.view','purchases.manage',
  'returns.view','returns.manage','shifts.view','shifts.manage'
 ); end if;
 if v_role='cashier' then return p_key in ('dashboard.view','pos.use','products.view','inventory.view'); end if;
 return false;
end;
$$;

-- Replace Owner permission allow-list and Admin Staff permission allow-list.
create or replace function public.owner_set_user_permission(p_user_id uuid,p_permission_key text,p_enabled boolean)
returns void language plpgsql security definer set search_path=public
as $$
declare v_target_role text;
begin
 if not public.is_owner_user() then raise exception 'Owner access required'; end if;
 select role into v_target_role from public.profiles where id=p_user_id and role in ('admin','cashier');
 if v_target_role is null then raise exception 'Target account not found'; end if;
 if p_permission_key not in ('dashboard.view','pos.use','products.view','products.manage','inventory.view','inventory.adjust','inventory.transfer','sales.view','reports.view','branches.manage','staff.manage','settings.manage','finance.view','finance.manage','customers.view','customers.manage','suppliers.view','suppliers.manage','purchases.view','purchases.manage','returns.view','returns.manage','shifts.view','shifts.manage') then raise exception 'Unknown permission'; end if;
 if v_target_role='cashier' and p_permission_key not in ('dashboard.view','pos.use','products.view','inventory.view','inventory.adjust','sales.view','reports.view','customers.view','customers.manage','shifts.view','shifts.manage') then raise exception 'Permission not available to Staff'; end if;
 insert into public.user_permissions(user_id,permission_key,enabled,updated_by)
 values(p_user_id,p_permission_key,p_enabled,auth.uid())
 on conflict(user_id,permission_key) do update set enabled=excluded.enabled,updated_at=now(),updated_by=auth.uid();
end;
$$;

create or replace function public.admin_set_staff_permission(p_user_id uuid,p_permission_key text,p_enabled boolean)
returns void language plpgsql security definer set search_path=public
as $$
begin
 if not public.is_active_admin_user() then raise exception 'Active Admin required'; end if;
 if p_permission_key not in ('dashboard.view','pos.use','products.view','inventory.view','inventory.adjust','sales.view','reports.view','customers.view','customers.manage','shifts.view','shifts.manage') then raise exception 'Permission not available to Staff'; end if;
 if not public.admin_can_view_staff(p_user_id) then raise exception 'Staff outside your business'; end if;
 insert into public.user_permissions(user_id,permission_key,enabled,updated_by)
 values(p_user_id,p_permission_key,p_enabled,auth.uid())
 on conflict(user_id,permission_key) do update set enabled=excluded.enabled,updated_at=now(),updated_by=auth.uid();
end;
$$;

revoke all on function public.yukk_can_operate_branch(uuid) from public;
grant execute on function public.yukk_can_operate_branch(uuid) to authenticated;
revoke all on function public.yukk_upsert_contact(text,uuid,uuid,text,text,text,text,text) from public;
revoke all on function public.yukk_receive_purchase(uuid,uuid,text,text,jsonb) from public;
revoke all on function public.yukk_create_sale_return(uuid,uuid,text,text,jsonb) from public;
revoke all on function public.yukk_open_cashier_shift(uuid,numeric,text) from public;
revoke all on function public.yukk_close_cashier_shift(uuid,numeric,text) from public;
grant execute on function public.yukk_upsert_contact(text,uuid,uuid,text,text,text,text,text) to authenticated;
grant execute on function public.yukk_receive_purchase(uuid,uuid,text,text,jsonb) to authenticated;
grant execute on function public.yukk_create_sale_return(uuid,uuid,text,text,jsonb) to authenticated;
grant execute on function public.yukk_open_cashier_shift(uuid,numeric,text) to authenticated;
grant execute on function public.yukk_close_cashier_shift(uuid,numeric,text) to authenticated;


-- Attach a customer to a completed sale without exposing cross-branch records.
alter table public.sales add column if not exists customer_id uuid references public.customers(id) on delete set null;

create or replace function public.yukk_attach_sale_customer(p_sale_id uuid,p_customer_id uuid)
returns void language plpgsql security definer set search_path=public
as $$
declare v_branch uuid;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Active account required'; end if;
 if not public.has_permission('customers.view') then raise exception 'Customer access required'; end if;
 select branch_id into v_branch from public.sales where id=p_sale_id and (cashier_id=auth.uid() or public.has_permission('sales.view'));
 if v_branch is null or not public.yukk_can_operate_branch(v_branch) then raise exception 'Sale access denied'; end if;
 if p_customer_id is not null and not exists(select 1 from public.customers where id=p_customer_id and branch_id=v_branch) then raise exception 'Customer does not belong to this branch'; end if;
 update public.sales set customer_id=p_customer_id where id=p_sale_id;
end;
$$;
revoke all on function public.yukk_attach_sale_customer(uuid,uuid) from public;
grant execute on function public.yukk_attach_sale_customer(uuid,uuid) to authenticated;
