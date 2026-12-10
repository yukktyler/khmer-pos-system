-- YUKK POS: preserve activity audit logs when deleting a Staff profile.
-- Keep the log entries; clear only the optional link to the deleted profile.
alter table public.activity_logs
  alter column user_id drop not null;

alter table public.activity_logs
  drop constraint if exists activity_logs_user_id_fkey;

alter table public.activity_logs
  add constraint activity_logs_user_id_fkey
  foreign key (user_id)
  references public.profiles(id)
  on delete set null;
