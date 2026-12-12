-- Prevent manual stock changes and branch transfers from consuming pending QR reservations.

CREATE OR REPLACE FUNCTION public.admin_adjust_stock(p_branch_id uuid, p_product_id uuid, p_delta integer, p_note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_qty integer;
  v_reserved integer := 0;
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
  IF p_delta = 0 THEN
    RAISE EXCEPTION 'Adjustment cannot be zero';
  END IF;

  SELECT quantity INTO v_qty
  FROM public.branch_inventory
  WHERE branch_id = p_branch_id AND product_id = p_product_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inventory missing or insufficient stock'; END IF;

  SELECT coalesce(sum(quantity),0)::integer INTO v_reserved
  FROM public.payment_stock_reservations r
  JOIN public.payment_transactions pt ON pt.id = r.payment_transaction_id
  WHERE r.branch_id = p_branch_id AND r.product_id = p_product_id
    AND pt.status = 'pending' AND pt.expires_at > now();
  IF v_qty + p_delta < v_reserved THEN
    RAISE EXCEPTION 'Stock is reserved for pending QR payments';
  END IF;

  UPDATE public.branch_inventory
  SET quantity = quantity + p_delta, updated_at = now()
  WHERE branch_id = p_branch_id AND product_id = p_product_id
  RETURNING quantity INTO v_qty;

  IF v_qty IS NULL THEN
    RAISE EXCEPTION 'Inventory missing or insufficient stock';
  END IF;

  INSERT INTO public.stock_movements(branch_id, product_id, movement_type, quantity_delta, reference, created_by)
  VALUES (p_branch_id, p_product_id, 'adjustment', p_delta,
    coalesce(p_note, 'Manual adjustment'), auth.uid());

  INSERT INTO public.activity_logs(user_id, action, entity, entity_id, metadata)
  VALUES (auth.uid(), 'admin_adjust_stock', 'inventory', p_product_id::text,
    jsonb_build_object('branch_id', p_branch_id, 'delta', p_delta));

  RETURN v_qty;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.yukk_stock_take(p_branch_id uuid, p_product_id uuid, p_counted_quantity integer, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_current integer;
  v_delta integer;
  v_reserved integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required';
  END IF;
  IF p_branch_id IS NULL OR p_product_id IS NULL THEN
    RAISE EXCEPTION 'Branch and product are required';
  END IF;
  IF p_counted_quantity IS NULL OR p_counted_quantity < 0 THEN
    RAISE EXCEPTION 'Counted quantity cannot be negative';
  END IF;
  IF NOT public.has_permission('inventory.adjust') THEN
    RAISE EXCEPTION 'Stock adjustment permission required';
  END IF;
  IF NOT public.yukk_can_operate_branch(p_branch_id) THEN
    RAISE EXCEPTION 'Branch access denied';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.products
    WHERE id = p_product_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Product is unavailable';
  END IF;
  IF NOT public.product_tenant_matches_branch(p_product_id, p_branch_id) THEN
    RAISE EXCEPTION 'Product and branch must belong to the same business';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.branches
    WHERE id = p_branch_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Branch is inactive';
  END IF;

  SELECT quantity INTO v_current
  FROM public.branch_inventory
  WHERE branch_id = p_branch_id AND product_id = p_product_id
  FOR UPDATE;
  IF NOT FOUND THEN
    v_current := 0;
  END IF;

  SELECT coalesce(sum(quantity),0)::integer INTO v_reserved
  FROM public.payment_stock_reservations r
  JOIN public.payment_transactions pt ON pt.id = r.payment_transaction_id
  WHERE r.branch_id = p_branch_id AND r.product_id = p_product_id
    AND pt.status = 'pending' AND pt.expires_at > now();
  IF p_counted_quantity < v_reserved THEN
    RAISE EXCEPTION 'Counted stock is below quantity reserved for pending QR payments';
  END IF;

  v_delta := p_counted_quantity - v_current;
  INSERT INTO public.branch_inventory(branch_id, product_id, quantity, updated_at)
  VALUES (p_branch_id, p_product_id, p_counted_quantity, now())
  ON CONFLICT (branch_id, product_id)
  DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = now();

  IF v_delta <> 0 THEN
    INSERT INTO public.stock_movements(branch_id, product_id, movement_type, quantity_delta, reference, created_by)
    VALUES (p_branch_id, p_product_id, 'stock_take', v_delta,
      coalesce(nullif(trim(p_note), ''), 'Stock take'), auth.uid());
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'previous_quantity', v_current,
    'counted_quantity', p_counted_quantity,
    'delta', v_delta
  );
END;
$function$
;

CREATE OR REPLACE FUNCTION public.yukk_stock_transfer(p_from_branch_id uuid, p_to_branch_id uuid, p_product_id uuid, p_quantity integer, p_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
DECLARE
  v_from_qty integer;
  v_ref text;
  v_reserved integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Active account required';
  END IF;
  IF p_from_branch_id IS NULL OR p_to_branch_id IS NULL OR p_product_id IS NULL THEN
    RAISE EXCEPTION 'Branch and product are required';
  END IF;
  IF p_from_branch_id = p_to_branch_id THEN
    RAISE EXCEPTION 'Source and destination branches must differ';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be a positive integer';
  END IF;
  IF NOT public.has_permission('inventory.transfer') THEN
    RAISE EXCEPTION 'Stock transfer permission required';
  END IF;
  IF NOT public.yukk_can_operate_branch(p_from_branch_id)
     OR NOT public.yukk_can_operate_branch(p_to_branch_id) THEN
    RAISE EXCEPTION 'Branch access denied';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.products
    WHERE id = p_product_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Product is unavailable';
  END IF;
  IF NOT public.product_tenant_matches_branch(p_product_id, p_from_branch_id)
     OR NOT public.product_tenant_matches_branch(p_product_id, p_to_branch_id) THEN
    RAISE EXCEPTION 'Product and branches must belong to the same business';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.branches
    WHERE id = p_from_branch_id AND is_active = true
  ) OR NOT EXISTS (
    SELECT 1 FROM public.branches
    WHERE id = p_to_branch_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'Both branches must be active';
  END IF;

  SELECT quantity INTO v_from_qty
  FROM public.branch_inventory
  WHERE branch_id = p_from_branch_id AND product_id = p_product_id
  FOR UPDATE;
  IF NOT FOUND THEN
    v_from_qty := 0;
  END IF;
  SELECT coalesce(sum(quantity),0)::integer INTO v_reserved
  FROM public.payment_stock_reservations r
  JOIN public.payment_transactions pt ON pt.id = r.payment_transaction_id
  WHERE r.branch_id = p_from_branch_id AND r.product_id = p_product_id
    AND pt.status = 'pending' AND pt.expires_at > now();
  IF v_from_qty - v_reserved < p_quantity THEN
    RAISE EXCEPTION 'Insufficient available source stock; some stock is reserved for pending QR payments';
  END IF;

  UPDATE public.branch_inventory
  SET quantity = quantity - p_quantity, updated_at = now()
  WHERE branch_id = p_from_branch_id AND product_id = p_product_id;

  INSERT INTO public.branch_inventory(branch_id, product_id, quantity, updated_at)
  VALUES (p_to_branch_id, p_product_id, p_quantity, now())
  ON CONFLICT (branch_id, product_id)
  DO UPDATE SET quantity = public.branch_inventory.quantity + EXCLUDED.quantity,
                updated_at = now();

  v_ref := coalesce(nullif(trim(p_reference), ''), 'Branch transfer')
    || ' [' || gen_random_uuid()::text || ']';

  INSERT INTO public.stock_movements(branch_id, product_id, movement_type, quantity_delta, reference, created_by)
  VALUES
    (p_from_branch_id, p_product_id, 'transfer_out', -p_quantity,
      v_ref || ' to ' || p_to_branch_id::text, auth.uid()),
    (p_to_branch_id, p_product_id, 'transfer_in', p_quantity,
      v_ref || ' from ' || p_from_branch_id::text, auth.uid());

  RETURN jsonb_build_object(
    'success', true,
    'quantity', p_quantity,
    'from_branch_id', p_from_branch_id,
    'to_branch_id', p_to_branch_id
  );
END;
$function$
;
