-- ==============================================================================
-- YESMYN Clothing Order Management System
-- Migration 004: Order Details Edit & Bulk Dispatch RPCs
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.update_order_details_tx(
  p_order_id UUID,
  p_order_source public.order_source,
  p_customer_name TEXT,
  p_customer_phone TEXT,
  p_delivery_address TEXT,
  p_city TEXT,
  p_district TEXT,
  p_product_code TEXT,
  p_product_name TEXT,
  p_size public.order_size,
  p_custom_size_details TEXT,
  p_quantity INTEGER,
  p_product_subtotal NUMERIC,
  p_discount NUMERIC,
  p_delivery_fee NUMERIC,
  p_payment_method public.payment_method,
  p_order_date DATE,
  p_expected_dispatch_date DATE,
  p_courier_id UUID,
  p_tracking_number TEXT,
  p_courier_reference_number TEXT,
  p_notes TEXT
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_actor_name TEXT;
  v_order public.orders%ROWTYPE;
  v_norm_phone TEXT;
  v_courier_name TEXT;
BEGIN
  IF NOT public.has_any_role('admin', 'supervisor', 'order_staff') THEN
    RAISE EXCEPTION 'Permission denied: your role cannot edit order details.';
  END IF;

  v_actor_id := auth.uid();
  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor_id;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  v_norm_phone := public.normalize_lk_phone(p_customer_phone);
  IF char_length(v_norm_phone) < 9 THEN
    RAISE EXCEPTION 'Invalid Sri Lankan phone number.';
  END IF;

  IF p_courier_id IS NOT NULL THEN
    SELECT name INTO v_courier_name FROM public.courier_companies WHERE id = p_courier_id;
  ELSE
    v_courier_name := NULL;
  END IF;

  UPDATE public.orders
  SET
    order_source = p_order_source,
    customer_name = trim(p_customer_name),
    customer_phone = v_norm_phone,
    delivery_address = trim(p_delivery_address),
    city = trim(p_city),
    district = trim(p_district),
    product_code = upper(trim(p_product_code)),
    product_name = NULLIF(trim(COALESCE(p_product_name, '')), ''),
    size = p_size,
    custom_size_details = NULLIF(trim(COALESCE(p_custom_size_details, '')), ''),
    quantity = p_quantity,
    product_subtotal = COALESCE(p_product_subtotal, 0),
    discount = COALESCE(p_discount, 0),
    delivery_fee = COALESCE(p_delivery_fee, 0),
    payment_method = p_payment_method,
    order_date = p_order_date,
    expected_dispatch_date = p_expected_dispatch_date,
    courier_id = p_courier_id,
    courier_name = v_courier_name,
    tracking_number = NULLIF(trim(COALESCE(p_tracking_number, '')), ''),
    courier_reference_number = NULLIF(trim(COALESCE(p_courier_reference_number, '')), ''),
    notes = NULLIF(trim(COALESCE(p_notes, '')), ''),
    updated_by = v_actor_id
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  INSERT INTO public.staff_activity_logs (
    staff_id, staff_name, action_type, entity_type, entity_id, order_id, order_number, description, metadata
  )
  VALUES (
    v_actor_id,
    COALESCE(v_actor_name, 'Staff'),
    'ORDER_UPDATED',
    'order',
    v_order.id,
    v_order.id,
    v_order.order_number,
    format('%s edited order %s (%s)', COALESCE(v_actor_name, 'Staff'), v_order.order_number, v_order.product_code),
    jsonb_build_object('product_code', v_order.product_code, 'grand_total', v_order.grand_total)
  );

  RETURN v_order;
END;
$$;

-- ------------------------------------------------------------------------------
-- Bulk Mark Selected Orders as Dispatched (Explicit user confirmation action)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.bulk_mark_dispatched_tx(
  p_order_ids UUID[],
  p_tracking_map JSONB DEFAULT '{}'::JSONB,
  p_notes TEXT DEFAULT NULL
)
RETURNS SETOF public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_oid UUID;
  v_tracking TEXT;
  v_updated public.orders%ROWTYPE;
BEGIN
  IF NOT public.has_any_role('admin', 'supervisor', 'dispatch_staff') THEN
    RAISE EXCEPTION 'Permission denied: cannot mark orders as dispatched.';
  END IF;

  IF p_order_ids IS NULL OR array_length(p_order_ids, 1) IS NULL THEN
    RETURN;
  END IF;

  FOREACH v_oid IN ARRAY p_order_ids LOOP
    v_tracking := NULLIF(trim(COALESCE(p_tracking_map ->> v_oid::TEXT, '')), '');
    v_updated := public.update_order_status_tx(
      p_order_id := v_oid,
      p_new_status := 'DISPATCHED'::public.order_status,
      p_notes := COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), 'Marked dispatched from Courier Dispatch'),
      p_is_restore := FALSE,
      p_tracking_number := v_tracking
    );
    RETURN NEXT v_updated;
  END LOOP;
END;
$$;
