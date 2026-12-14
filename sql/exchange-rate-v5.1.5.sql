-- YUKK POS V5.1.5: Shared USD/KHR exchange-rate setting
create table if not exists public.app_settings (
  setting_key text primary key,
  numeric_value numeric(18,4) not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
drop policy if exists "Authenticated users can read app settings" on public.app_settings;
create policy "Authenticated users can read app settings" on public.app_settings for select to authenticated using (true);
drop policy if exists "Owners can insert app settings" on public.app_settings;
create policy "Owners can insert app settings" on public.app_settings for insert to authenticated with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'owner'));
drop policy if exists "Owners can update app settings" on public.app_settings;
create policy "Owners can update app settings" on public.app_settings for update to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'owner')) with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'owner'));
grant select, insert, update on public.app_settings to authenticated;
insert into public.app_settings (setting_key, numeric_value) values ('usd_khr_rate', 4100) on conflict (setting_key) do nothing;
