-- ==============================================================================
-- YESMYN Clothing Order Management System
-- Migration 002: Triggers, Helper Functions, and Transactional RPCs
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Phone Normalization Helper (Sri Lanka)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.normalize_lk_phone(p_phone TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  cleaned TEXT;
BEGIN
  cleaned := regexp_replace(COALESCE(p_phone, ''), '[^0-9+]', '', 'g');
  IF cleaned LIKE '+94%' THEN
    cleaned := '0' || substring(cleaned FROM 4);
  ELSIF cleaned LIKE '94%' AND char_length(cleaned) = 11 THEN
    cleaned := '0' || substring(cleaned FROM 3);
  ELSIF char_length(cleaned) = 9 AND cleaned NOT LIKE '0%' THEN
    cleaned := '0' || cleaned;
  END IF;
  RETURN cleaned;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. Role & Auth Helper Functions (Used by RLS & RPCs)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_active_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.staff_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = auth.uid()
    AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_any_role(VARIADIC allowed_roles public.staff_role[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role() = ANY(allowed_roles), FALSE);
$$;

-- ------------------------------------------------------------------------------
-- 3. Automatic Updated-At Trigger
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_system_settings_updated_at ON public.system_settings;
CREATE TRIGGER trg_system_settings_updated_at
  BEFORE UPDATE ON public.system_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_courier_companies_updated_at ON public.courier_companies;
CREATE TRIGGER trg_courier_companies_updated_at
  BEFORE UPDATE ON public.courier_companies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_customer_addresses_updated_at ON public.customer_addresses;
CREATE TRIGGER trg_customer_addresses_updated_at
  BEFORE UPDATE ON public.customer_addresses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 4. Automatic Order Financial Calculation Trigger
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.calculate_order_financials()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.grand_total := GREATEST(
    0,
    ROUND(COALESCE(NEW.product_subtotal, 0) - COALESCE(NEW.discount, 0) + COALESCE(NEW.delivery_fee, 0), 2)
  );
  NEW.amount_paid := GREATEST(0, ROUND(COALESCE(NEW.amount_paid, 0), 2));
  NEW.outstanding_balance := GREATEST(0, ROUND(NEW.grand_total - NEW.amount_paid, 2));

  IF NEW.payment_method = 'COD' AND NEW.payment_status NOT IN ('PAID', 'REFUNDED') THEN
    NEW.cod_collection_amount := NEW.outstanding_balance;
  ELSE
    NEW.cod_collection_amount := 0.00;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_financials ON public.orders;
CREATE TRIGGER trg_orders_financials
  BEFORE INSERT OR UPDATE OF product_subtotal, discount, delivery_fee, amount_paid, payment_method, payment_status
  ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.calculate_order_financials();

-- ------------------------------------------------------------------------------
-- 5. Automatic Customer Aggregate Stats Trigger
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.refresh_customer_stats_for_id(p_customer_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_customer_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.customers c
  SET
    total_orders = COALESCE(stats.cnt, 0),
    total_purchase_value = COALESCE(stats.total_val, 0.00),
    last_order_at = stats.last_at
  FROM (
    SELECT
      COUNT(*) FILTER (WHERE order_status <> 'CANCELLED')::INTEGER AS cnt,
      COALESCE(SUM(grand_total) FILTER (WHERE order_status NOT IN ('CANCELLED', 'RETURNED')), 0.00) AS total_val,
      MAX(created_at) AS last_at
    FROM public.orders
    WHERE customer_id = p_customer_id
  ) stats
  WHERE c.id = p_customer_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_refresh_customer_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.refresh_customer_stats_for_id(OLD.customer_id);
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.customer_id IS DISTINCT FROM NEW.customer_id THEN
      PERFORM public.refresh_customer_stats_for_id(OLD.customer_id);
    END IF;
    PERFORM public.refresh_customer_stats_for_id(NEW.customer_id);
    RETURN NEW;
  ELSE
    PERFORM public.refresh_customer_stats_for_id(NEW.customer_id);
    RETURN NEW;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_customer_stats ON public.orders;
CREATE TRIGGER trg_orders_customer_stats
  AFTER INSERT OR UPDATE OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.trg_refresh_customer_stats();

-- ------------------------------------------------------------------------------
-- 6. Handle New Auth User -> Profile Sync (Secure: ignores client user_metadata role)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT;
  v_role public.staff_role;
  v_app_role TEXT;
BEGIN
  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
    split_part(COALESCE(NEW.email, 'Staff'), '@', 1)
  );

  v_app_role := NEW.raw_app_meta_data->>'role';
  IF v_app_role IN ('admin', 'supervisor', 'order_staff', 'dispatch_staff', 'delivery_manager') THEN
    v_role := v_app_role::public.staff_role;
  ELSE
    v_role := 'order_staff'::public.staff_role;
  END IF;

  INSERT INTO public.profiles (id, full_name, email, phone, role, is_active)
  VALUES (
    NEW.id,
    v_full_name,
    COALESCE(NEW.email, ''),
    NEW.raw_user_meta_data->>'phone',
    v_role,
    TRUE
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ------------------------------------------------------------------------------
-- 7. Transactional Order Creation RPC
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_order_tx(
  p_submission_token UUID,
  p_order_source public.order_source,
  p_intake_type public.intake_type,
  p_external_order_id TEXT,
  p_customer_id UUID,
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
  p_amount_paid NUMERIC,
  p_payment_method public.payment_method,
  p_payment_status public.payment_status,
  p_payment_reference TEXT,
  p_payment_proof_url TEXT,
  p_order_date DATE,
  p_expected_dispatch_date DATE,
  p_courier_id UUID,
  p_tracking_number TEXT,
  p_notes TEXT,
  p_actor_id UUID DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_actor_name TEXT;
  v_existing public.orders%ROWTYPE;
  v_norm_phone TEXT;
  v_customer_id UUID;
  v_address_id UUID;
  v_courier_name TEXT;
  v_order public.orders%ROWTYPE;
  v_addr_count INTEGER;
  v_is_service BOOLEAN;
BEGIN
  v_is_service := COALESCE(current_setting('request.jwt.claim.role', TRUE), '') = 'service_role'
                  OR auth.uid() IS NULL;

  IF NOT v_is_service THEN
    IF NOT public.has_any_role('admin', 'supervisor', 'order_staff') THEN
      RAISE EXCEPTION 'Permission denied: your role cannot create orders.';
    END IF;
    v_actor_id := auth.uid();
  ELSE
    v_actor_id := p_actor_id;
  END IF;

  IF v_actor_id IS NOT NULL THEN
    SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor_id;
  END IF;
  v_actor_name := COALESCE(v_actor_name, CASE WHEN p_intake_type = 'auto_import' THEN 'Website Import API' ELSE 'System' END);

  -- 1. Idempotency check via submission_token
  IF p_submission_token IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.orders WHERE submission_token = p_submission_token LIMIT 1;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  -- 2. Duplicate external import check
  IF p_external_order_id IS NOT NULL AND trim(p_external_order_id) <> '' THEN
    SELECT * INTO v_existing
    FROM public.orders
    WHERE order_source = p_order_source AND external_order_id = trim(p_external_order_id)
    LIMIT 1;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  -- 3. Resolve or create customer without creating duplicates
  v_norm_phone := public.normalize_lk_phone(p_customer_phone);
  IF char_length(v_norm_phone) < 9 THEN
    RAISE EXCEPTION 'Invalid Sri Lankan phone number.';
  END IF;

  IF p_customer_id IS NOT NULL THEN
    SELECT id INTO v_customer_id FROM public.customers WHERE id = p_customer_id;
  END IF;

  IF v_customer_id IS NULL THEN
    SELECT id INTO v_customer_id FROM public.customers WHERE phone = v_norm_phone LIMIT 1;
  END IF;

  IF v_customer_id IS NULL THEN
    INSERT INTO public.customers (full_name, phone, created_by)
    VALUES (trim(p_customer_name), v_norm_phone, v_actor_id)
    RETURNING id INTO v_customer_id;
  ELSE
    UPDATE public.customers
    SET full_name = COALESCE(NULLIF(trim(p_customer_name), ''), full_name)
    WHERE id = v_customer_id;
  END IF;

  -- 4. Find or attach delivery address
  SELECT id INTO v_address_id
  FROM public.customer_addresses
  WHERE customer_id = v_customer_id
    AND lower(trim(address_line)) = lower(trim(p_delivery_address))
    AND lower(trim(city)) = lower(trim(p_city))
    AND lower(trim(district)) = lower(trim(p_district))
  LIMIT 1;

  IF v_address_id IS NULL THEN
    SELECT COUNT(*) INTO v_addr_count FROM public.customer_addresses WHERE customer_id = v_customer_id;
    INSERT INTO public.customer_addresses (customer_id, label, address_line, city, district, is_default)
    VALUES (
      v_customer_id,
      CASE WHEN v_addr_count = 0 THEN 'Primary' ELSE 'Delivery #' || (v_addr_count + 1) END,
      trim(p_delivery_address),
      trim(p_city),
      trim(p_district),
      v_addr_count = 0
    )
    RETURNING id INTO v_address_id;
  END IF;

  -- 5. Resolve courier name
  IF p_courier_id IS NOT NULL THEN
    SELECT name INTO v_courier_name FROM public.courier_companies WHERE id = p_courier_id;
  END IF;

  -- 6. Insert order (trigger auto-calculates grand_total, outstanding_balance, cod_collection_amount)
  INSERT INTO public.orders (
    submission_token,
    order_source,
    intake_type,
    external_order_id,
    customer_id,
    customer_address_id,
    customer_name,
    customer_phone,
    delivery_address,
    city,
    district,
    product_code,
    product_name,
    size,
    custom_size_details,
    quantity,
    product_subtotal,
    discount,
    delivery_fee,
    amount_paid,
    payment_method,
    payment_status,
    payment_reference,
    payment_proof_url,
    payment_confirmation_date,
    payment_confirmed_by,
    order_status,
    order_date,
    expected_dispatch_date,
    courier_id,
    courier_name,
    tracking_number,
    notes,
    created_by,
    updated_by
  )
  VALUES (
    p_submission_token,
    p_order_source,
    p_intake_type,
    NULLIF(trim(COALESCE(p_external_order_id, '')), ''),
    v_customer_id,
    v_address_id,
    trim(p_customer_name),
    v_norm_phone,
    trim(p_delivery_address),
    trim(p_city),
    trim(p_district),
    upper(trim(p_product_code)),
    NULLIF(trim(COALESCE(p_product_name, '')), ''),
    p_size,
    NULLIF(trim(COALESCE(p_custom_size_details, '')), ''),
    p_quantity,
    COALESCE(p_product_subtotal, 0),
    COALESCE(p_discount, 0),
    COALESCE(p_delivery_fee, 0),
    COALESCE(p_amount_paid, 0),
    p_payment_method,
    p_payment_status,
    NULLIF(trim(COALESCE(p_payment_reference, '')), ''),
    NULLIF(trim(COALESCE(p_payment_proof_url, '')), ''),
    CASE WHEN p_payment_status = 'PAID' THEN NOW() ELSE NULL END,
    CASE WHEN p_payment_status = 'PAID' THEN v_actor_id ELSE NULL END,
    'NEW',
    COALESCE(p_order_date, (NOW() AT TIME ZONE 'Asia/Colombo')::DATE),
    COALESCE(p_expected_dispatch_date, (NOW() AT TIME ZONE 'Asia/Colombo')::DATE),
    p_courier_id,
    v_courier_name,
    NULLIF(trim(COALESCE(p_tracking_number, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_actor_id,
    v_actor_id
  )
  RETURNING * INTO v_order;

  -- 7. Record initial status history
  INSERT INTO public.order_status_history (order_id, previous_status, new_status, is_restore, notes, changed_by)
  VALUES (
    v_order.id,
    NULL,
    'NEW',
    FALSE,
    CASE WHEN p_intake_type = 'auto_import' THEN 'Imported automatically from website' ELSE 'Order created' END,
    v_actor_id
  );

  -- 8. Record initial payment transaction if amount_paid > 0
  IF COALESCE(p_amount_paid, 0) > 0 THEN
    INSERT INTO public.payment_transactions (
      order_id, amount, transaction_type, payment_method, payment_status_after,
      reference_number, proof_url, notes, recorded_by, confirmed_by
    )
    VALUES (
      v_order.id,
      p_amount_paid,
      'PAYMENT',
      p_payment_method,
      p_payment_status,
      NULLIF(trim(COALESCE(p_payment_reference, '')), ''),
      NULLIF(trim(COALESCE(p_payment_proof_url, '')), ''),
      'Initial payment recorded at order creation',
      v_actor_id,
      CASE WHEN p_payment_status = 'PAID' THEN v_actor_id ELSE NULL END
    );
  END IF;

  -- 9. Log staff/system activity
  INSERT INTO public.staff_activity_logs (
    staff_id, staff_name, action_type, entity_type, entity_id, order_id, order_number, description, metadata
  )
  VALUES (
    v_actor_id,
    v_actor_name,
    CASE WHEN p_intake_type = 'auto_import' THEN 'WEBSITE_ORDER_IMPORTED' ELSE 'ORDER_CREATED' END,
    'order',
    v_order.id,
    v_order.id,
    v_order.order_number,
    format('%s created order %s for %s (%s)', v_actor_name, v_order.order_number, v_order.customer_name, v_order.product_code),
    jsonb_build_object('source', v_order.order_source, 'intake_type', v_order.intake_type, 'grand_total', v_order.grand_total)
  );

  RETURN v_order;
END;
$$;

-- ------------------------------------------------------------------------------
-- 8. Transactional Order Status Transition & Restore RPC
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_order_status_tx(
  p_order_id UUID,
  p_new_status public.order_status,
  p_notes TEXT DEFAULT NULL,
  p_is_restore BOOLEAN DEFAULT FALSE,
  p_return_reason TEXT DEFAULT NULL,
  p_return_date DATE DEFAULT NULL,
  p_return_notes TEXT DEFAULT NULL,
  p_tracking_number TEXT DEFAULT NULL,
  p_courier_reference TEXT DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.staff_role;
  v_actor_id UUID;
  v_actor_name TEXT;
  v_order public.orders%ROWTYPE;
  v_prev_status public.order_status;
  v_action_type TEXT;
  v_allowed BOOLEAN := FALSE;
BEGIN
  v_actor_id := auth.uid();
  v_role := public.current_user_role();

  IF v_actor_id IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: inactive or unauthenticated user.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor_id;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  v_prev_status := v_order.order_status;
  IF v_prev_status = p_new_status THEN
    RETURN v_order;
  END IF;

  -- Role-based transition enforcement
  IF v_role IN ('admin', 'supervisor') THEN
    v_allowed := TRUE;
  ELSIF v_role = 'order_staff' THEN
    v_allowed := p_new_status IN ('NEW', 'CONFIRMED', 'PROCESSING', 'READY_TO_DISPATCH', 'ON_HOLD', 'CANCELLED')
                 AND v_prev_status NOT IN ('DISPATCHED', 'DELIVERED', 'RETURNED');
  ELSIF v_role = 'dispatch_staff' THEN
    v_allowed := (p_new_status IN ('READY_TO_DISPATCH', 'DISPATCHED', 'ON_HOLD'))
                 OR (p_is_restore AND v_prev_status = 'DISPATCHED' AND p_new_status = 'READY_TO_DISPATCH');
  ELSIF v_role = 'delivery_manager' THEN
    v_allowed := (p_new_status IN ('DELIVERED', 'RETURNED', 'DELIVERY_FAILED'))
                 OR (p_is_restore AND v_prev_status IN ('DELIVERED', 'RETURNED', 'DELIVERY_FAILED')
                     AND p_new_status IN ('DISPATCHED', 'READY_TO_DISPATCH', 'DELIVERY_FAILED'));
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Permission denied: role % cannot change order status from % to %.', v_role, v_prev_status, p_new_status;
  END IF;

  -- Return validation & return_records insertion
  IF p_new_status = 'RETURNED' THEN
    IF NULLIF(trim(COALESCE(p_return_reason, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Return reason is required when marking an order as Returned.';
    END IF;

    INSERT INTO public.return_records (
      order_id, return_reason, return_date, return_notes, courier_id, courier_name, is_active, recorded_by
    )
    VALUES (
      v_order.id,
      trim(p_return_reason),
      COALESCE(p_return_date, (NOW() AT TIME ZONE 'Asia/Colombo')::DATE),
      NULLIF(trim(COALESCE(p_return_notes, '')), ''),
      v_order.courier_id,
      v_order.courier_name,
      TRUE,
      v_actor_id
    );
  END IF;

  -- If restoring away from RETURNED, deactivate active return record while keeping history
  IF v_prev_status = 'RETURNED' AND p_new_status <> 'RETURNED' THEN
    UPDATE public.return_records
    SET is_active = FALSE, restored_at = NOW(), restored_by = v_actor_id
    WHERE order_id = v_order.id AND is_active = TRUE;
  END IF;

  -- Update order status ONLY (NEVER auto-change payment_status!)
  UPDATE public.orders
  SET
    order_status = p_new_status,
    tracking_number = COALESCE(NULLIF(trim(COALESCE(p_tracking_number, '')), ''), tracking_number),
    courier_reference_number = COALESCE(NULLIF(trim(COALESCE(p_courier_reference, '')), ''), courier_reference_number),
    dispatched_at = CASE
      WHEN p_new_status = 'DISPATCHED' THEN COALESCE(dispatched_at, NOW())
      ELSE dispatched_at
    END,
    delivered_at = CASE
      WHEN p_new_status = 'DELIVERED' THEN NOW()
      WHEN p_is_restore AND v_prev_status = 'DELIVERED' THEN NULL
      ELSE delivered_at
    END,
    returned_at = CASE
      WHEN p_new_status = 'RETURNED' THEN NOW()
      WHEN p_is_restore AND v_prev_status = 'RETURNED' THEN NULL
      ELSE returned_at
    END,
    cancelled_at = CASE
      WHEN p_new_status = 'CANCELLED' THEN NOW()
      WHEN p_is_restore AND v_prev_status = 'CANCELLED' THEN NULL
      ELSE cancelled_at
    END,
    updated_by = v_actor_id
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  INSERT INTO public.order_status_history (
    order_id, previous_status, new_status, is_restore, notes, changed_by
  )
  VALUES (
    v_order.id,
    v_prev_status,
    p_new_status,
    COALESCE(p_is_restore, FALSE),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_actor_id
  );

  v_action_type := CASE
    WHEN COALESCE(p_is_restore, FALSE) THEN 'ORDER_RESTORED'
    WHEN p_new_status = 'CONFIRMED' THEN 'ORDER_CONFIRMED'
    WHEN p_new_status = 'DISPATCHED' THEN 'ORDER_DISPATCHED'
    WHEN p_new_status = 'DELIVERED' THEN 'ORDER_DELIVERED'
    WHEN p_new_status = 'RETURNED' THEN 'ORDER_RETURNED'
    ELSE 'ORDER_STATUS_UPDATED'
  END;

  INSERT INTO public.staff_activity_logs (
    staff_id, staff_name, action_type, entity_type, entity_id, order_id, order_number, description, metadata
  )
  VALUES (
    v_actor_id,
    COALESCE(v_actor_name, 'Staff'),
    v_action_type,
    'order',
    v_order.id,
    v_order.id,
    v_order.order_number,
    format('%s changed %s status from %s to %s', COALESCE(v_actor_name, 'Staff'), v_order.order_number, v_prev_status, p_new_status),
    jsonb_build_object(
      'previous_status', v_prev_status,
      'new_status', p_new_status,
      'is_restore', COALESCE(p_is_restore, FALSE),
      'notes', p_notes
    )
  );

  RETURN v_order;
END;
$$;

-- ------------------------------------------------------------------------------
-- 9. Transactional Payment Recording & Confirmation RPC
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_order_payment_tx(
  p_order_id UUID,
  p_amount NUMERIC,
  p_transaction_type TEXT,
  p_payment_method public.payment_method,
  p_new_payment_status public.payment_status,
  p_reference_number TEXT DEFAULT NULL,
  p_proof_url TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_confirm_payment BOOLEAN DEFAULT FALSE
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.staff_role;
  v_actor_id UUID;
  v_actor_name TEXT;
  v_allow_sup BOOLEAN;
  v_order public.orders%ROWTYPE;
  v_new_amount_paid NUMERIC(12, 2);
BEGIN
  v_actor_id := auth.uid();
  v_role := public.current_user_role();

  IF v_actor_id IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: inactive or unauthenticated user.';
  END IF;

  SELECT allow_supervisor_payment_confirm INTO v_allow_sup FROM public.system_settings WHERE id = 1;

  IF NOT (
    v_role = 'admin'
    OR (v_role = 'supervisor' AND COALESCE(v_allow_sup, TRUE))
  ) THEN
    RAISE EXCEPTION 'Permission denied: only Admin or authorized Supervisor can manage/confirm payments.';
  END IF;

  IF p_transaction_type NOT IN ('PAYMENT', 'REFUND', 'ADJUSTMENT') THEN
    RAISE EXCEPTION 'Invalid transaction type.';
  END IF;

  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor_id;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF p_transaction_type = 'PAYMENT' THEN
    v_new_amount_paid := GREATEST(0, ROUND(v_order.amount_paid + COALESCE(p_amount, 0), 2));
  ELSIF p_transaction_type = 'REFUND' THEN
    v_new_amount_paid := GREATEST(0, ROUND(v_order.amount_paid - COALESCE(p_amount, 0), 2));
  ELSE
    v_new_amount_paid := GREATEST(0, ROUND(COALESCE(p_amount, v_order.amount_paid), 2));
  END IF;

  UPDATE public.orders
  SET
    payment_method = COALESCE(p_payment_method, payment_method),
    payment_status = p_new_payment_status,
    amount_paid = v_new_amount_paid,
    payment_reference = COALESCE(NULLIF(trim(COALESCE(p_reference_number, '')), ''), payment_reference),
    payment_proof_url = COALESCE(NULLIF(trim(COALESCE(p_proof_url, '')), ''), payment_proof_url),
    payment_confirmation_date = CASE
      WHEN p_confirm_payment OR p_new_payment_status = 'PAID' THEN NOW()
      ELSE payment_confirmation_date
    END,
    payment_confirmed_by = CASE
      WHEN p_confirm_payment OR p_new_payment_status = 'PAID' THEN v_actor_id
      ELSE payment_confirmed_by
    END,
    updated_by = v_actor_id
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  INSERT INTO public.payment_transactions (
    order_id, amount, transaction_type, payment_method, payment_status_after,
    reference_number, proof_url, notes, recorded_by, confirmed_by
  )
  VALUES (
    v_order.id,
    COALESCE(p_amount, 0),
    p_transaction_type,
    v_order.payment_method,
    v_order.payment_status,
    NULLIF(trim(COALESCE(p_reference_number, '')), ''),
    NULLIF(trim(COALESCE(p_proof_url, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_actor_id,
    CASE WHEN p_confirm_payment OR p_new_payment_status = 'PAID' THEN v_actor_id ELSE NULL END
  );

  INSERT INTO public.staff_activity_logs (
    staff_id, staff_name, action_type, entity_type, entity_id, order_id, order_number, description, metadata
  )
  VALUES (
    v_actor_id,
    COALESCE(v_actor_name, 'Staff'),
    CASE WHEN p_confirm_payment OR p_new_payment_status = 'PAID' THEN 'PAYMENT_CONFIRMED' ELSE 'PAYMENT_RECORDED' END,
    'payment',
    v_order.id,
    v_order.id,
    v_order.order_number,
    format('%s recorded %s of LKR %s on %s (%s)', COALESCE(v_actor_name, 'Staff'), p_transaction_type, COALESCE(p_amount, 0), v_order.order_number, v_order.payment_status),
    jsonb_build_object(
      'amount', p_amount,
      'transaction_type', p_transaction_type,
      'payment_status', v_order.payment_status,
      'amount_paid', v_order.amount_paid,
      'outstanding_balance', v_order.outstanding_balance
    )
  );

  RETURN v_order;
END;
$$;

-- ------------------------------------------------------------------------------
-- 10. Record Courier Excel Export Batch RPC (Does NOT auto-mark dispatched)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_courier_export_tx(
  p_dispatch_date DATE,
  p_courier_id UUID,
  p_courier_name TEXT,
  p_file_name TEXT,
  p_order_ids UUID[]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id UUID;
  v_actor_name TEXT;
  v_batch_id UUID;
  v_count INTEGER;
BEGIN
  IF NOT public.has_any_role('admin', 'supervisor', 'dispatch_staff') THEN
    RAISE EXCEPTION 'Permission denied: cannot export courier sheets.';
  END IF;

  v_actor_id := auth.uid();
  SELECT full_name INTO v_actor_name FROM public.profiles WHERE id = v_actor_id;
  v_count := COALESCE(array_length(p_order_ids, 1), 0);

  INSERT INTO public.courier_export_batches (
    dispatch_date, courier_id, courier_name, file_name, order_count, order_ids, exported_by
  )
  VALUES (
    p_dispatch_date, p_courier_id, p_courier_name, p_file_name, v_count, p_order_ids, v_actor_id
  )
  RETURNING id INTO v_batch_id;

  IF v_count > 0 THEN
    UPDATE public.orders
    SET
      last_exported_at = NOW(),
      export_count = export_count + 1
    WHERE id = ANY(p_order_ids);
  END IF;

  INSERT INTO public.staff_activity_logs (
    staff_id, staff_name, action_type, entity_type, entity_id, description, metadata
  )
  VALUES (
    v_actor_id,
    COALESCE(v_actor_name, 'Staff'),
    'COURIER_SHEET_EXPORTED',
    'export',
    v_batch_id,
    format('%s exported %s (%s orders for %s)', COALESCE(v_actor_name, 'Staff'), p_file_name, v_count, p_courier_name),
    jsonb_build_object('dispatch_date', p_dispatch_date, 'courier_name', p_courier_name, 'order_count', v_count, 'file_name', p_file_name)
  );

  RETURN v_batch_id;
END;
$$;
