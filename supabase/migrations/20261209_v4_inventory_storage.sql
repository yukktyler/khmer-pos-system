-- YUKK POS V4 additive migration
-- Safe additive changes only: no table drops, no existing sales/data deletion.
-- Review and run in Supabase SQL Editor after taking a database backup.

create or replace function public.yukk_stock_transfer(
  p_from_branch_id uuid,
  p_to_branch_id uuid,
  p_product_id uuid,
  p_quantity integer,
  p_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_active boolean;
  v_from_qty integer;
  v_ref text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_from_branch_id is null or p_to_branch_id is null or p_product_id is null then
    raise exception 'Branch and product are required';
  end if;
  if p_from_branch_id = p_to_branch_id then raise exception 'Source and destination branches must differ'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Quantity must be a positive integer'; end if;

  select role, is_active into v_role, v_active
  from public.profiles where id = auth.uid();
  if not found or v_active is distinct from true or v_role not in ('owner','admin') then
    raise exception 'Permission denied';
  end if;

  if v_role <> 'owner' and (
    not exists (select 1 from public.user_branches where user_id = auth.uid() and branch_id = p_from_branch_id)
    or not exists (select 1 from public.user_branches where user_id = auth.uid() and branch_id = p_to_branch_id)
  ) then raise exception 'Branch access denied'; end if;

  if not exists (select 1 from public.branches where id = p_from_branch_id and is_active = true)
     or not exists (select 1 from public.branches where id = p_to_branch_id and is_active = true) then
    raise exception 'Both branches must be active';
  end if;
  if not exists (select 1 from public.products where id = p_product_id and is_active = true) then
    raise exception 'Product is unavailable';
  end if;

  select quantity into v_from_qty
  from public.branch_inventory
  where branch_id = p_from_branch_id and product_id = p_product_id
  for update;
  if not found then v_from_qty := 0; end if;
  if v_from_qty < p_quantity then raise exception 'Insufficient source stock'; end if;

  update public.branch_inventory
  set quantity = quantity - p_quantity, updated_at = now()
  where branch_id = p_from_branch_id and product_id = p_product_id;

  insert into public.branch_inventory(branch_id, product_id, quantity, updated_at)
  values (p_to_branch_id, p_product_id, p_quantity, now())
  on conflict (branch_id, product_id)
  do update set quantity = public.branch_inventory.quantity + excluded.quantity, updated_at = now();

  v_ref := coalesce(nullif(trim(p_reference), ''), 'Branch transfer') || ' [' || gen_random_uuid()::text || ']';
  insert into public.stock_movements(branch_id, product_id, movement_type, quantity_delta, reference, created_by)
  values
    (p_from_branch_id, p_product_id, 'transfer_out', -p_quantity, v_ref || ' to ' || p_to_branch_id::text, auth.uid()),
    (p_to_branch_id, p_product_id, 'transfer_in', p_quantity, v_ref || ' from ' || p_from_branch_id::text, auth.uid());

  return jsonb_build_object('success', true, 'quantity', p_quantity, 'from_branch_id', p_from_branch_id, 'to_branch_id', p_to_branch_id);
end;
$$;

create or replace function public.yukk_stock_take(
  p_branch_id uuid,
  p_product_id uuid,
  p_counted_quantity integer,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_active boolean;
  v_current integer;
  v_delta integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_branch_id is null or p_product_id is null then raise exception 'Branch and product are required'; end if;
  if p_counted_quantity is null or p_counted_quantity < 0 then raise exception 'Counted quantity cannot be negative'; end if;

  select role, is_active into v_role, v_active
  from public.profiles where id = auth.uid();
  if not found or v_active is distinct from true or v_role not in ('owner','admin') then
    raise exception 'Permission denied';
  end if;
  if v_role <> 'owner' and not exists (
    select 1 from public.user_branches where user_id = auth.uid() and branch_id = p_branch_id
  ) then raise exception 'Branch access denied'; end if;
  if not exists (select 1 from public.branches where id = p_branch_id and is_active = true) then raise exception 'Branch is inactive'; end if;
  if not exists (select 1 from public.products where id = p_product_id and is_active = true) then raise exception 'Product is unavailable'; end if;

  select quantity into v_current from public.branch_inventory
  where branch_id = p_branch_id and product_id = p_product_id for update;
  if not found then v_current := 0; end if;
  v_delta := p_counted_quantity - v_current;

  insert into public.branch_inventory(branch_id, product_id, quantity, updated_at)
  values (p_branch_id, p_product_id, p_counted_quantity, now())
  on conflict (branch_id, product_id)
  do update set quantity = excluded.quantity, updated_at = now();

  if v_delta <> 0 then
    insert into public.stock_movements(branch_id, product_id, movement_type, quantity_delta, reference, created_by)
    values (p_branch_id, p_product_id, 'stock_take', v_delta, coalesce(nullif(trim(p_note), ''), 'Stock take'), auth.uid());
  end if;

  return jsonb_build_object('success', true, 'previous_quantity', v_current, 'counted_quantity', p_counted_quantity, 'delta', v_delta);
end;
$$;

revoke all on function public.yukk_stock_transfer(uuid,uuid,uuid,integer,text) from public;
revoke all on function public.yukk_stock_take(uuid,uuid,integer,text) from public;
grant execute on function public.yukk_stock_transfer(uuid,uuid,uuid,integer,text) to authenticated;
grant execute on function public.yukk_stock_take(uuid,uuid,integer,text) to authenticated;

-- Product image storage. Public read is intentional for catalog images;
-- write/update/delete is restricted to active Owner/Admin profiles.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 8388608, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "YUKK product images admin insert" on storage.objects;
create policy "YUKK product images admin insert" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'product-images'
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active = true and p.role in ('owner','admin'))
);

drop policy if exists "YUKK product images admin update" on storage.objects;
create policy "YUKK product images admin update" on storage.objects
for update to authenticated
using (
  bucket_id = 'product-images'
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active = true and p.role in ('owner','admin'))
)
with check (
  bucket_id = 'product-images'
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active = true and p.role in ('owner','admin'))
);

drop policy if exists "YUKK product images admin delete" on storage.objects;
create policy "YUKK product images admin delete" on storage.objects
for delete to authenticated
using (
  bucket_id = 'product-images'
  and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active = true and p.role in ('owner','admin'))
);

-- Activity logging RPCs. The authenticated user can only write their own log entry.
create or replace function public.yukk_log_activity(
  p_action text,
  p_entity text default 'app',
  p_entity_id uuid default null,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_active boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select is_active into v_active from public.profiles where id = auth.uid();
  if v_active is distinct from true then raise exception 'Account inactive'; end if;
  if nullif(trim(p_action), '') is null then raise exception 'Action is required'; end if;
  insert into public.activity_logs(user_id, action, entity, metadata, created_at)
  values (auth.uid(), left(p_action, 100), left(coalesce(p_entity, 'app'), 100), coalesce(p_metadata, '{}'::jsonb), now());
  return jsonb_build_object('success', true);
end;
$$;

create or replace function public.yukk_get_activity_logs(p_limit integer default 100)
returns table (
  id text,
  user_id text,
  full_name text,
  username text,
  action text,
  entity text,
  entity_id text,
  metadata jsonb,
  created_at text
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_role text;
  v_active boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select role, is_active into v_role, v_active from public.profiles where id = auth.uid();
  if v_active is distinct from true then raise exception 'Account inactive'; end if;
  return query
    select l.id::text, l.user_id::text, p.full_name, p.username, l.action, l.entity, l.entity_id::text, l.metadata, l.created_at::text
    from public.activity_logs l
    left join public.profiles p on p.id = l.user_id
    where
      v_role = 'owner'
      or l.user_id = auth.uid()
      or (v_role = 'admin' and p.role = 'cashier' and exists (
        select 1 from public.user_branches mine
        join public.user_branches theirs on theirs.branch_id = mine.branch_id
        where mine.user_id = auth.uid() and theirs.user_id = l.user_id
      ))
    order by l.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500));
end;
$$;

revoke all on function public.yukk_log_activity(text,text,uuid,jsonb) from public;
revoke all on function public.yukk_get_activity_logs(integer) from public;
grant execute on function public.yukk_log_activity(text,text,uuid,jsonb) to authenticated;
grant execute on function public.yukk_get_activity_logs(integer) to authenticated;
