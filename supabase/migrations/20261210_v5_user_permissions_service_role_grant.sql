-- YUKK POS: allow the trusted manage-user Edge Function to clean up permission rows.
-- This grant is limited to service_role; it does not expose the table to browser clients.
grant select, insert, update, delete
on table public.user_permissions
to service_role;
