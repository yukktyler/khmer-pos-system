-- KHMER POS V3.1 cloud foundation
-- Run only in your new Supabase project. Review/test before production.
create extension if not exists pgcrypto;

create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  phone text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'User',
  role text not null default 'cashier' check (role in ('owner','admin','cashier')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.user_branches (
  user_id uuid not null references public.profiles(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  primary key(user_id, branch_id)
);
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sku text not null unique,
  category text not null default 'General',
  cost_price numeric(14,2) not null default 0 check(cost_price >= 0),
  selling_price numeric(14,2) not null check(selling_price >= 0),
  min_stock integer not null default 0 check(min_stock >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.branch_inventory (
  branch_id uuid not null references public.branches(id),
  product_id uuid not null references public.products(id),
  quantity integer not null default 0 check(quantity >= 0),
  updated_at timestamptz not null default now(),
  primary key(branch_id, product_id)
);
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  invoice_no text not null unique,
  branch_id uuid not null references public.branches(id),
  cashier_id uuid not null references public.profiles(id),
  subtotal numeric(14,2) not null check(subtotal >= 0),
  discount numeric(14,2) not null default 0 check(discount >= 0),
  total numeric(14,2) not null check(total >= 0),
  payment_method text not null,
  payment_status text not null default 'pending'
    check(payment_status in ('pending','paid','refunded','void')),
  created_at timestamptz not null default now()
);
create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid references public.products(id),
  product_name text not null,
  quantity integer not null check(quantity > 0),
  unit_price numeric(14,2) not null check(unit_price >= 0),
  unit_cost numeric(14,2) not null check(unit_cost >= 0)
);
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  product_id uuid not null references public.products(id),
  movement_type text not null,
  quantity_delta integer not null,
  reference text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id),
  action text not null,
  entity text,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.profiles where id=auth.uid() and is_active) $$;
create or replace function public.is_admin_user()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.profiles where id=auth.uid() and is_active and role in ('owner','admin')) $$;
create or replace function public.can_access_branch(p_branch uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select public.is_admin_user() or exists(
 select 1 from public.user_branches where user_id=auth.uid() and branch_id=p_branch
) $$;

alter table public.branches enable row level security;
alter table public.profiles enable row level security;
alter table public.user_branches enable row level security;
alter table public.products enable row level security;
alter table public.branch_inventory enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.activity_logs enable row level security;

drop policy if exists "profile read self or admin" on public.profiles;
create policy "profile read self or admin" on public.profiles for select
using(id=auth.uid() or public.is_admin_user());
drop policy if exists "membership read self or admin" on public.user_branches;
create policy "membership read self or admin" on public.user_branches for select
using(user_id=auth.uid() or public.is_admin_user());
drop policy if exists "branch read authorized" on public.branches;
create policy "branch read authorized" on public.branches for select
using(public.can_access_branch(id));
drop policy if exists "products read authenticated" on public.products;
create policy "products read authenticated" on public.products for select
using(public.is_active_user());
drop policy if exists "inventory read assigned branch" on public.branch_inventory;
create policy "inventory read assigned branch" on public.branch_inventory for select
using(public.can_access_branch(branch_id));
drop policy if exists "sales read assigned branch" on public.sales;
create policy "sales read assigned branch" on public.sales for select
using(public.can_access_branch(branch_id));
drop policy if exists "sale items read authorized sale" on public.sale_items;
create policy "sale items read authorized sale" on public.sale_items for select
using(exists(select 1 from public.sales s where s.id=sale_id and public.can_access_branch(s.branch_id)));
drop policy if exists "stock movements read assigned branch" on public.stock_movements;
create policy "stock movements read assigned branch" on public.stock_movements for select
using(public.can_access_branch(branch_id));
drop policy if exists "activity logs read admin" on public.activity_logs;
create policy "activity logs read admin" on public.activity_logs for select
using(public.is_admin_user());

create or replace function public.pos_checkout(
 p_branch_id uuid, p_payment_method text, p_items jsonb, p_discount numeric default 0
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_sale_id uuid; v_invoice text; v_subtotal numeric(14,2):=0; v_total numeric(14,2);
 v_item jsonb; v_product public.products%rowtype; v_qty integer;
begin
 if auth.uid() is null or not public.is_active_user() then raise exception 'Unauthorized'; end if;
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
 for v_item in select * from jsonb_array_elements(p_items) loop
   v_qty:=(v_item->>'quantity')::integer;
   select * into v_product from public.products where id=(v_item->>'product_id')::uuid;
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
revoke all on function public.pos_checkout(uuid,text,jsonb,numeric) from public;
grant execute on function public.pos_checkout(uuid,text,jsonb,numeric) to authenticated;
