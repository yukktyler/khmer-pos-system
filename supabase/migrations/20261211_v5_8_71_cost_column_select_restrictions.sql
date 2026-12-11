-- V5.8.71: restrict direct reads of sensitive cost columns.
-- Apply only after the V5.8.69 frontend is confirmed live. The app now
-- retrieves these fields through the permission-checked RPCs introduced in
-- 20261211_v5_8_69_cost_price_security_foundation.sql.

REVOKE SELECT ON TABLE public.products FROM authenticated;
GRANT SELECT (
  id,
  name,
  sku,
  category,
  selling_price,
  min_stock,
  is_active,
  created_at,
  image_path,
  image_url,
  owner_admin_id,
  selling_price_usd,
  selling_price_khr
) ON TABLE public.products TO authenticated;

REVOKE SELECT (cost_price, cost_price_usd, cost_price_khr)
ON TABLE public.products FROM authenticated;

REVOKE SELECT ON TABLE public.sale_items FROM authenticated;
GRANT SELECT (
  id,
  sale_id,
  product_id,
  product_name,
  quantity,
  unit_price
) ON TABLE public.sale_items TO authenticated;

REVOKE SELECT (unit_cost)
ON TABLE public.sale_items FROM authenticated;
