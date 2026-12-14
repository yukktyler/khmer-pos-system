-- YUKK POS Advanced Permissions v1
-- Run once in Supabase SQL Editor after deploying this branch.
create table if not exists public.user_permissions (
  user_id uuid not null references public.profiles(id) on delete cascade,
  permission_key text not null,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id),
  primary key(user_id, permission_key),
  constraint user_permissions_key_check check (permission_key in (
    'dashboard.view','pos.use','products.view','products.manage',
    'inventory.view','inventory.adjust','inventory.transfer','sales.view',
    'reports.view','branches.manage','staff.manage','settings.manage','finance.view'
  ))
);
alter table public.user_permissions enable row level security;
drop policy if exists user_permissions_read on public.user_permissions;
create policy user_permissions_read on public.user_permissions for select to authenticated
using (user_id = auth.uid() or public.is_admin_user());
drop policy if exists user_permissions_owner_write on public.user_permissions;
create policy user_permissions_owner_write on public.user_permissions for all to authenticated
using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='owner' and p.is_active))
with check (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='owner' and p.is_active));

create or replace function public.has_permission(p_key text)
returns boolean language sql stable security definer set search_path=public
as $$
 select case
   when exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role='owner') then true
   when exists(select 1 from public.user_permissions up where up.user_id=auth.uid() and up.permission_key=p_key) then
     coalesce((select up.enabled from public.user_permissions up where up.user_id=auth.uid() and up.permission_key=p_key),false)
   else
     case
       when p_key='pos.use' then exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','cashier'))
       when p_key in ('dashboard.view','products.view','products.manage','inventory.view','inventory.adjust','inventory.transfer','sales.view','reports.view','branches.manage','staff.manage','settings.manage','finance.view') then
         exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role='admin')
       else false
     end
   end
$$;
grant execute on function public.has_permission(text) to authenticated;

create or replace function public.owner_set_user_permission(p_user_id uuid,p_permission_key text,p_enabled boolean)
returns void language plpgsql security definer set search_path=public
as $$
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and role='owner' and is_active) then
   raise exception 'Owner access required';
 end if;
 if p_permission_key not in ('dashboard.view','pos.use','products.view','products.manage','inventory.view','inventory.adjust','inventory.transfer','sales.view','reports.view','branches.manage','staff.manage','settings.manage','finance.view') then
   raise exception 'Unknown permission';
 end if;
 if not exists(select 1 from public.profiles where id=p_user_id and role <> 'owner') then raise exception 'Target staff not found'; end if;
 insert into public.user_permissions(user_id,permission_key,enabled,updated_by)
 values(p_user_id,p_permission_key,p_enabled,auth.uid())
 on conflict(user_id,permission_key) do update set enabled=excluded.enabled,updated_at=now(),updated_by=auth.uid();
end $$;
grant execute on function public.owner_set_user_permission(uuid,text,boolean) to authenticated;

create or replace function public.admin_upsert_product(
 p_id uuid,p_name text,p_sku text,p_category text,p_cost numeric,p_price numeric,
 p_min_stock integer,p_branch_id uuid,p_quantity integer
) returns uuid language plpgsql security definer set search_path=public
as $$
declare v_id uuid; v_old_qty integer:=0; v_delta integer:=0;
begin
 if not public.has_permission('products.manage') then raise exception 'Product management permission required'; end if;
 if not public.can_access_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
 if coalesce(trim(p_name),'')='' or coalesce(trim(p_sku),'')='' then raise exception 'Name and SKU are required'; end if;
 if p_cost<0 or p_price<0 or p_min_stock<0 or p_quantity<0 then raise exception 'Invalid negative value'; end if;
 if p_id is null then
   insert into public.products(name,sku,category,cost_price,selling_price,min_stock)
   values(trim(p_name),trim(p_sku),coalesce(nullif(trim(p_category),''),'General'),p_cost,p_price,p_min_stock) returning id into v_id;
 else
   update public.products set name=trim(p_name),sku=trim(p_sku),category=coalesce(nullif(trim(p_category),''),'General'),
    cost_price=p_cost,selling_price=p_price,min_stock=p_min_stock where id=p_id returning id into v_id;
   if v_id is null then raise exception 'Product not found'; end if;
 end if;
 select quantity into v_old_qty from public.branch_inventory where branch_id=p_branch_id and product_id=v_id for update;
 v_old_qty:=coalesce(v_old_qty,0); v_delta:=p_quantity-v_old_qty;
 if v_delta<>0 and not public.has_permission('inventory.adjust') then raise exception 'Stock adjustment permission required'; end if;
 insert into public.branch_inventory(branch_id,product_id,quantity) values(p_branch_id,v_id,p_quantity)
 on conflict(branch_id,product_id) do update set quantity=excluded.quantity,updated_at=now();
 if v_delta<>0 then
  insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
  values(p_branch_id,v_id,'product_save_adjustment',v_delta,'Product save',auth.uid());
 end if;
 insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
 values(auth.uid(),'admin_upsert_product','product',v_id::text,jsonb_build_object('branch_id',p_branch_id,'quantity',p_quantity));
 return v_id;
end $$;

create or replace function public.admin_adjust_stock(p_branch_id uuid,p_product_id uuid,p_delta integer,p_note text default null)
returns integer language plpgsql security definer set search_path=public
as $$
declare v_qty integer;
begin
 if not public.has_permission('inventory.adjust') then raise exception 'Stock adjustment permission required'; end if;
 if not public.can_access_branch(p_branch_id) then raise exception 'Branch access denied'; end if;
 if p_delta=0 then raise exception 'Adjustment cannot be zero'; end if;
 update public.branch_inventory set quantity=quantity+p_delta,updated_at=now()
 where branch_id=p_branch_id and product_id=p_product_id and quantity+p_delta>=0 returning quantity into v_qty;
 if v_qty is null then raise exception 'Inventory missing or insufficient stock'; end if;
 insert into public.stock_movements(branch_id,product_id,movement_type,quantity_delta,reference,created_by)
 values(p_branch_id,p_product_id,'adjustment',p_delta,coalesce(p_note,'Manual adjustment'),auth.uid());
 insert into public.activity_logs(user_id,action,entity,entity_id,metadata)
 values(auth.uid(),'admin_adjust_stock','inventory',p_product_id::text,jsonb_build_object('branch_id',p_branch_id,'delta',p_delta));
 return v_qty;
end $$;
revoke all on function public.admin_upsert_product(uuid,text,text,text,numeric,numeric,integer,uuid,integer) from public;
revoke all on function public.admin_adjust_stock(uuid,uuid,integer,text) from public;
grant execute on function public.admin_upsert_product(uuid,text,text,text,numeric,numeric,integer,uuid,integer) to authenticated;
grant execute on function public.admin_adjust_stock(uuid,uuid,integer,text) to authenticated;
