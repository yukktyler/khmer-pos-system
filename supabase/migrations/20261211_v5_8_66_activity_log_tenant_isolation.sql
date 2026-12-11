-- YUKK POS V5.8.66 — Activity log tenant isolation and attribution.
-- Preserve historical rows; only enrich records where their branch/tenant is provable.

create or replace function public.yukk_enrich_activity_log_tenant()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_branch_id uuid;
  v_owner_admin_id uuid;
  v_product_id uuid;
  v_sale_id uuid;
begin
  -- Normalize the legacy POS key without trusting it for authorization.
  if new.metadata ? 'branch_id'
     and coalesce(new.metadata->>'branch_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_branch_id := (new.metadata->>'branch_id')::uuid;
  elsif new.metadata ? 'branch'
     and coalesce(new.metadata->>'branch', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_branch_id := (new.metadata->>'branch')::uuid;
  end if;

  -- Resolve branch context from the durable business record when absent.
  if v_branch_id is null and new.entity_id is not null
     and new.entity_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if new.entity = 'sale' then
      v_sale_id := new.entity_id::uuid;
      select s.branch_id into v_branch_id from public.sales s where s.id = v_sale_id;
    elsif new.entity = 'payment_transaction' then
      select pt.branch_id into v_branch_id
      from public.payment_transactions pt where pt.id = new.entity_id::uuid;
    elsif new.entity = 'product' then
      v_product_id := new.entity_id::uuid;
      select p.owner_admin_id into v_owner_admin_id
      from public.products p where p.id = v_product_id;
      if found then
        new.metadata := new.metadata || jsonb_build_object(
          'owner_admin_id', v_owner_admin_id,
          'branch_ids', coalesce((
            select jsonb_agg(distinct bi.branch_id)
            from public.branch_inventory bi where bi.product_id = v_product_id
          ), '[]'::jsonb)
        );
      end if;
    end if;
  end if;

  if v_branch_id is not null then
    select b.owner_admin_id into v_owner_admin_id
    from public.branches b where b.id = v_branch_id;

    new.metadata := (coalesce(new.metadata, '{}'::jsonb) - 'branch')
      || jsonb_build_object('branch_id', v_branch_id, 'owner_admin_id', v_owner_admin_id);
  end if;

  return new;
end;
$$;

drop trigger if exists activity_logs_enrich_tenant on public.activity_logs;
create trigger activity_logs_enrich_tenant
before insert on public.activity_logs
for each row execute function public.yukk_enrich_activity_log_tenant();

-- Product deletion must snapshot ownership and all inventory branches before
-- deleting either the inventory rows or the product row.
create or replace function public.admin_delete_product(p_product_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_admin_id uuid;
  v_branch_ids jsonb;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Active account required';
  end if;
  if not (public.is_owner_user() or public.is_active_admin_user()) then
    raise exception 'Only Admin can permanently delete products';
  end if;
  if not public.has_permission('products.manage') then
    raise exception 'Product management permission required';
  end if;
  if not public.can_manage_product_tenant(p_product_id) then
    raise exception 'Product tenant access denied';
  end if;

  select p.owner_admin_id into v_owner_admin_id
  from public.products p where p.id = p_product_id;

  select coalesce(jsonb_agg(distinct bi.branch_id), '[]'::jsonb)
  into v_branch_ids
  from public.branch_inventory bi
  where bi.product_id = p_product_id;

  update public.sale_items set product_id = null where product_id = p_product_id;
  delete from public.branch_inventory where product_id = p_product_id;
  delete from public.products where id = p_product_id;

  insert into public.activity_logs(user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'product_deleted', 'product', p_product_id::text,
    jsonb_build_object(
      'owner_admin_id', v_owner_admin_id,
      'branch_ids', v_branch_ids,
      'sales_history_preserved', true,
      'stock_movement_history_preserved', true
    )
  );
end;
$$;

revoke all on function public.admin_delete_product(uuid) from public;
grant execute on function public.admin_delete_product(uuid) to authenticated;

-- Capture product ownership and every assigned inventory branch before update.
create or replace function public.admin_set_product_active(
  p_product_id uuid,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner_admin_id uuid;
  v_branch_ids jsonb;
begin
  if auth.uid() is null or not public.is_active_user() then
    raise exception 'Active account required';
  end if;
  if not public.has_permission('products.manage') then
    raise exception 'Product management permission required';
  end if;
  if not public.can_manage_product_tenant(p_product_id) then
    raise exception 'Product tenant access denied';
  end if;

  select p.owner_admin_id into v_owner_admin_id
  from public.products p where p.id = p_product_id;
  if not found then raise exception 'Product not found'; end if;

  select coalesce(jsonb_agg(distinct bi.branch_id), '[]'::jsonb)
  into v_branch_ids
  from public.branch_inventory bi
  where bi.product_id = p_product_id;

  update public.products set is_active = p_is_active where id = p_product_id;

  insert into public.activity_logs(user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(),
    case when p_is_active then 'product_activated' else 'product_deactivated' end,
    'product',
    p_product_id::text,
    jsonb_build_object(
      'owner_admin_id', v_owner_admin_id,
      'branch_ids', v_branch_ids
    )
  );
end;
$$;

revoke all on function public.admin_set_product_active(uuid, boolean) from public;
grant execute on function public.admin_set_product_active(uuid, boolean) to authenticated;

-- Owner sees only their own global activity. Admin sees their own activity and
-- activity by staff that belongs to their tenant. Cashiers have no read access.
drop policy if exists "activity logs read owner" on public.activity_logs;
drop policy if exists activity_logs_select_tenant_scope on public.activity_logs;

create policy activity_logs_select_tenant_scope
on public.activity_logs
for select
to authenticated
using (
  (
    public.is_owner_user()
    and user_id = auth.uid()
  )
  or
  (
    public.is_active_admin_user()
    and (
      user_id = auth.uid()
      or public.admin_can_view_staff(user_id)
    )
  )
);

-- Keep the RPC used by the Activity Logs screen aligned with the table policy.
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

  select role, is_active into v_role, v_active
  from public.profiles where id = auth.uid();

  if v_active is distinct from true then raise exception 'Account inactive'; end if;
  if v_role not in ('owner', 'admin') then
    raise exception 'Activity log access denied';
  end if;

  return query
    select
      l.id::text, l.user_id::text, p.full_name, p.username,
      l.action, l.entity, l.entity_id::text, l.metadata, l.created_at::text
    from public.activity_logs l
    left join public.profiles p on p.id = l.user_id
    where
      (v_role = 'owner' and l.user_id = auth.uid())
      or
      (v_role = 'admin' and (
        l.user_id = auth.uid()
        or public.admin_can_view_staff(l.user_id)
      ))
    order by l.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500));
end;
$$;

revoke all on function public.yukk_get_activity_logs(integer) from public;
grant execute on function public.yukk_get_activity_logs(integer) to authenticated;

-- Backfill only POS rows whose sale-to-branch relationship still exists.
update public.activity_logs l
set metadata = (coalesce(l.metadata, '{}'::jsonb) - 'branch')
  || jsonb_build_object(
    'branch_id', s.branch_id,
    'owner_admin_id', b.owner_admin_id
  )
from public.sales s
join public.branches b on b.id = s.branch_id
where l.action = 'pos_checkout'
  and l.entity = 'sale'
  and s.id::text = l.entity_id
  and (
    not (coalesce(l.metadata, '{}'::jsonb) ? 'branch_id')
    or not (coalesce(l.metadata, '{}'::jsonb) ? 'owner_admin_id')
  );

-- Backfill product logs only while the referenced product still exists.
update public.activity_logs l
set metadata = coalesce(l.metadata, '{}'::jsonb)
  || jsonb_build_object(
    'owner_admin_id', p.owner_admin_id,
    'branch_ids', coalesce((
      select jsonb_agg(distinct bi.branch_id)
      from public.branch_inventory bi where bi.product_id = p.id
    ), '[]'::jsonb)
  )
from public.products p
where l.entity = 'product'
  and l.entity_id = p.id::text
  and l.action in ('product_activated', 'product_deactivated')
  and not (coalesce(l.metadata, '{}'::jsonb) ? 'owner_admin_id');

