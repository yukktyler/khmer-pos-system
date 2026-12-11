-- V5.8.69 security foundation: keep cost data behind permission-checked RPCs.
-- Column-level SELECT restrictions are applied only after the frontend consumes these RPCs.

CREATE OR REPLACE FUNCTION public.yukk_get_product_costs(p_product_ids uuid[])
RETURNS TABLE (
  product_id uuid,
  cost_price numeric,
  cost_price_usd numeric,
  cost_price_khr numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required';
  END IF;

  IF NOT public.has_permission('finance.view') THEN
    RAISE EXCEPTION 'Finance view permission required';
  END IF;

  RETURN QUERY
  SELECT p.id, p.cost_price, p.cost_price_usd, p.cost_price_khr
  FROM public.products AS p
  WHERE p.id = ANY(COALESCE(p_product_ids, ARRAY[]::uuid[]))
    AND public.can_manage_product_tenant(p.id);
END;
$function$;

REVOKE ALL ON FUNCTION public.yukk_get_product_costs(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yukk_get_product_costs(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.yukk_get_sale_item_costs(p_sale_ids uuid[])
RETURNS TABLE (
  sale_item_id uuid,
  sale_id uuid,
  unit_cost numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required';
  END IF;

  IF NOT public.has_permission('finance.view') THEN
    RAISE EXCEPTION 'Finance view permission required';
  END IF;

  IF COALESCE(cardinality(p_sale_ids), 0) > 500 THEN
    RAISE EXCEPTION 'Too many sales requested';
  END IF;

  RETURN QUERY
  SELECT si.id, si.sale_id, si.unit_cost
  FROM public.sale_items AS si
  JOIN public.sales AS s ON s.id = si.sale_id
  WHERE si.sale_id = ANY(COALESCE(p_sale_ids, ARRAY[]::uuid[]))
    AND public.yukk_can_operate_branch(s.branch_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.yukk_get_sale_item_costs(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.yukk_get_sale_item_costs(uuid[]) TO authenticated;

-- Harden the unused legacy image RPC as well as the current RPC.
CREATE OR REPLACE FUNCTION public.admin_update_product_image(
  p_id uuid,
  p_branch_id uuid,
  p_image_path text,
  p_image_url text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_user() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  IF p_id IS NULL OR p_branch_id IS NULL
     OR NOT public.product_tenant_matches_branch(p_id, p_branch_id) THEN
    RAISE EXCEPTION 'Product or branch access denied';
  END IF;

  IF p_image_path IS NULL OR p_image_url IS NULL
     OR p_image_path !~ ('^' || p_id::text || '/[0-9]+\\.jpg$') THEN
    RAISE EXCEPTION 'Invalid product image data';
  END IF;

  UPDATE public.products
  SET image_path = p_image_path, image_url = p_image_url
  WHERE id = p_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_update_product_image(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_product_image(uuid, uuid, text, text) TO authenticated;
