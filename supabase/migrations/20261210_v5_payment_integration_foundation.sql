-- YUKK POS v5.4.0 — payment integration foundation
-- Adds a payment ledger for ABA PayWay and direct Bakong KHQR.
-- No payment is marked paid by the browser. Only trusted Edge Functions/service role may write status.

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete restrict,
  sale_id uuid references public.sales(id) on delete set null,
  provider text not null check (provider in ('aba_payway','bakong_direct')),
  currency text not null check (currency in ('USD','KHR')),
  amount numeric(14,2) not null check (amount > 0),
  status text not null default 'pending'
    check (status in ('pending','paid','failed','expired','cancelled')),
  order_reference text not null unique,
  provider_transaction_id text,
  qr_payload text,
  qr_md5 text,
  expires_at timestamptz,
  paid_at timestamptz,
  payer_account_masked text,
  provider_bank_name text,
  provider_payment_type text,
  provider_metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists payment_transactions_branch_created_idx
  on public.payment_transactions(branch_id, created_at desc);

create index if not exists payment_transactions_status_expiry_idx
  on public.payment_transactions(status, expires_at)
  where status = 'pending';

create index if not exists payment_transactions_qr_md5_idx
  on public.payment_transactions(qr_md5)
  where qr_md5 is not null;

create unique index if not exists payment_transactions_provider_txn_uidx
  on public.payment_transactions(provider, provider_transaction_id)
  where provider_transaction_id is not null;

alter table public.payment_transactions enable row level security;

drop policy if exists payment_transactions_select_pos_branch on public.payment_transactions;
create policy payment_transactions_select_pos_branch
on public.payment_transactions for select to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.is_active = true
      and (
        p.role = 'owner'
        or (
          exists (
            select 1 from public.user_branches ub
            where ub.user_id = auth.uid()
              and ub.branch_id = payment_transactions.branch_id
          )
          and exists (
            select 1 from public.user_permissions up
            where up.user_id = auth.uid()
              and up.permission_key = 'pos.use'
              and up.enabled = true
          )
        )
      )
  )
);

-- Intentionally no authenticated INSERT/UPDATE/DELETE policies.
-- Payment intents and verified payment status must be written by trusted server-side functions only.
