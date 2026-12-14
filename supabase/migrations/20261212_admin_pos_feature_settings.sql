create table if not exists public.admin_pos_settings (
  admin_id uuid primary key references public.profiles(id) on delete cascade,
  discount_enabled boolean not null default true,
  customer_enabled boolean not null default true,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

alter table public.admin_pos_settings enable row level security;
revoke all on table public.admin_pos_settings from anon, authenticated;
grant select, insert, update on table public.admin_pos_settings to authenticated;

drop policy if exists admin_pos_settings_select_tenant on public.admin_pos_settings;
create policy admin_pos_settings_select_tenant
on public.admin_pos_settings for select to authenticated
using (private.admin_can_access_exchange_rate(admin_id));

drop policy if exists admin_pos_settings_insert_admin on public.admin_pos_settings;
create policy admin_pos_settings_insert_admin
on public.admin_pos_settings for insert to authenticated
with check (admin_id = (select auth.uid()) and private.is_active_admin_user());

drop policy if exists admin_pos_settings_update_admin on public.admin_pos_settings;
create policy admin_pos_settings_update_admin
on public.admin_pos_settings for update to authenticated
using (admin_id = (select auth.uid()) and private.is_active_admin_user())
with check (admin_id = (select auth.uid()) and private.is_active_admin_user());
