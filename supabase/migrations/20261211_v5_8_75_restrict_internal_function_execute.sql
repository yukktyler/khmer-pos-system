-- V5.8.75: these SECURITY DEFINER helpers are internal-only.
-- Three are trigger functions; the two boolean helpers are called only by
-- SECURITY DEFINER routines and are not used by RLS policies or the frontend.

REVOKE ALL ON FUNCTION public.attach_admin_branch_membership()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.initialize_admin_exchange_rate()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.set_stock_movement_product_snapshot()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.is_active_user()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.is_admin_user()
FROM PUBLIC, anon, authenticated;
