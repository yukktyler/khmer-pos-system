-- YUKK POS v5.5.2 — Isolated USD/KHR exchange rates per Admin business.
-- Existing Admins are initialized from the legacy global rate (or 4,100).
-- Owner accounts do not read or manage Admin exchange rates.

create table if not exists public.admin_exchange_rates (
  admin_id uuid primary key references public.profiles(id) on delete cascade,
  usd_khr_rate numeric(12,2) not null default 4100
    check (usd_khr_rate >= 1 and usd_khr_rate <= 1000000),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.admin_exchange_rates enable row level security;

create or replace function public.admin_can_access_exchange_rate(p_admin_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select
    (
      exists (select 1 from public.profiles p
        where p.id = auth.uid() and p.role = 'admin' and p.is_active = true)
      and p_admin_id = auth.uid()
    )
    or
    (
      exists (select 1 from public.profiles p
        where p.id = auth.uid() and p.role = 'cashier' and p.is_active = true)
      and exists (
        select 1 from public.user_branches ub
        join public.branches b on b.id = ub.branch_id
        where ub.user_id = auth.uid() and b.owner_admin_id = p_admin_id
      )
    );
$$;

drop policy if exists admin_exchange_rates_select_tenant on public.admin_exchange_rates;
create policy admin_exchange_rates_select_tenant on public.admin_exchange_rates
for select to authenticated
using (public.admin_can_access_exchange_rate(admin_id));

drop policy if exists admin_exchange_rates_insert_admin on public.admin_exchange_rates;
create policy admin_exchange_rates_insert_admin on public.admin_exchange_rates
for insert to authenticated
with check (
  admin_id = auth.uid()
  and exists (select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.is_active = true)
);

drop policy if exists admin_exchange_rates_update_admin on public.admin_exchange_rates;
create policy admin_exchange_rates_update_admin on public.admin_exchange_rates
for update to authenticated
using (
  admin_id = auth.uid()
  and exists (select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.is_active = true)
)
with check (
  admin_id = auth.uid()
  and exists (select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.is_active = true)
);

insert into public.admin_exchange_rates(admin_id, usd_khr_rate, updated_at)
select p.id,
  coalesce((select s.numeric_value from public.app_settings s
    where s.setting_key = 'usd_khr_rate' limit 1), 4100),
  now()
from public.profiles p
where p.role = 'admin' and p.is_active = true
on conflict (admin_id) do nothing;

create or replace function public.initialize_admin_exchange_rate()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.role = 'admin' and new.is_active = true then
    insert into public.admin_exchange_rates(admin_id, usd_khr_rate)
    values (new.id, 4100) on conflict (admin_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_initialize_admin_exchange_rate on public.profiles;
create trigger trg_initialize_admin_exchange_rate
after insert or update of role, is_active on public.profiles
for each row execute function public.initialize_admin_exchange_rate();

revoke all on function public.admin_can_access_exchange_rate(uuid) from public;
grant execute on function public.admin_can_access_exchange_rate(uuid) to authenticated;
grant select, insert, update on public.admin_exchange_rates to authenticated;
