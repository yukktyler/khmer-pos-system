-- Add missing FK indexes reported by Supabase Performance Advisor.
-- Non-destructive: adds indexes only; no rows or existing indexes are removed.
create index if not exists pos_checkout_idempotency_branch_id_idx
  on private.pos_checkout_idempotency (branch_id);

create index if not exists pos_checkout_idempotency_sale_id_idx
  on private.pos_checkout_idempotency (sale_id);

create index if not exists admin_pos_settings_updated_by_idx
  on public.admin_pos_settings (updated_by);
