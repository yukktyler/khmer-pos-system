-- Tighten movement type validation so NULL cannot be interpreted as stock-out.
CREATE OR REPLACE FUNCTION public.admin_record_stock_movement(
  p_branch_id uuid,
  p_product_id uuid,
  p_movement_type text,
  p_quantity integer,
  p_note text DEFAULT NULL::text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_qty integer;
  v_delta integer;
  v_reserved integer := 0;
  v_reference text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required';
  END IF;
  IF NOT public.has_permission('inventory.adjust') THEN
    RAISE EXCEPTION 'Stock adjustment permission required';
  END IF;
  IF NOT public.can_access_branch(p_branch_id) THEN
    RAISE EXCEPTION 'Branch access denied';
  END IF;
  IF NOT public.product_tenant_matches_branch(p_product_id, p_branch_id) THEN
    RAISE EXCEPTION 'Product and branch must belong to the same business and assigned branch';
  END IF;
  IF p_movement_type IS NULL OR p_movement_type NOT IN ('stock_in', 'stock_out') THEN
    RAISE EXCEPTION 'Movement type must be stock_in or stock_out';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be a positive whole number';
  END IF;

  v_delta := CASE WHEN p_movement_type = 'stock_in' THEN p_quantity ELSE -p_quantity END;

  SELECT quantity INTO v_qty
  FROM public.branch_inventory
  WHERE branch_id = p_branch_id AND product_id = p_product_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory missing for this branch';
  END IF;

  SELECT coalesce(sum(r.quantity), 0)::integer INTO v_reserved
  FROM public.payment_stock_reservations AS r
  JOIN public.payment_transactions AS pt ON pt.id = r.payment_transaction_id
  WHERE r.branch_id = p_branch_id
    AND r.product_id = p_product_id
    AND pt.status = 'pending'
    AND pt.expires_at > pg_catalog.now();

  IF v_qty + v_delta < v_reserved THEN
    RAISE EXCEPTION 'Stock is reserved for pending QR payments';
  END IF;

  UPDATE public.branch_inventory
  SET quantity = quantity + v_delta, updated_at = pg_catalog.now()
  WHERE branch_id = p_branch_id AND product_id = p_product_id
  RETURNING quantity INTO v_qty;

  v_reference := coalesce(
    nullif(pg_catalog.btrim(p_note), ''),
    CASE WHEN p_movement_type = 'stock_in' THEN 'Barcode stock in' ELSE 'Barcode stock out' END
  );

  INSERT INTO public.stock_movements(
    branch_id, product_id, movement_type, quantity_delta, reference, created_by
  )
  VALUES (p_branch_id, p_product_id, p_movement_type, v_delta, v_reference, auth.uid());

  INSERT INTO public.activity_logs(user_id, action, entity, entity_id, metadata)
  VALUES (
    auth.uid(),
    'admin_record_stock_movement',
    'inventory',
    p_product_id::text,
    pg_catalog.jsonb_build_object(
      'branch_id', p_branch_id,
      'movement_type', p_movement_type,
      'quantity', p_quantity,
      'delta', v_delta
    )
  );

  RETURN v_qty;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_record_stock_movement(uuid, uuid, text, integer, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_record_stock_movement(uuid, uuid, text, integer, text)
TO authenticated;
