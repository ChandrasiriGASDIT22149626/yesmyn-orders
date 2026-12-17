-- ==============================================================================
-- YESMYN Clothing Order Management System
-- Migration 003: Row Level Security (RLS) Policies & Role Enforcement
-- ==============================================================================

-- Enable RLS on all business tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courier_companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.return_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.website_order_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courier_export_batches ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 1. profiles
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Active staff can view profiles" ON public.profiles;
CREATE POLICY "Active staff can view profiles"
  ON public.profiles FOR SELECT
  USING (
    auth.uid() = id
    OR public.is_active_staff()
  );

DROP POLICY IF EXISTS "Only admins can insert profiles" ON public.profiles;
CREATE POLICY "Only admins can insert profiles"
  ON public.profiles FOR INSERT
  WITH CHECK (public.has_any_role('admin'));

DROP POLICY IF EXISTS "Only admins can update profiles safely" ON public.profiles;
CREATE POLICY "Only admins can update profiles safely"
  ON public.profiles FOR UPDATE
  USING (public.has_any_role('admin'))
  WITH CHECK (
    public.has_any_role('admin')
    AND (id <> auth.uid() OR (role = 'admin' AND is_active = TRUE))
  );

DROP POLICY IF EXISTS "Only admins can delete other profiles" ON public.profiles;
CREATE POLICY "Only admins can delete other profiles"
  ON public.profiles FOR DELETE
  USING (public.has_any_role('admin') AND id <> auth.uid());

-- ------------------------------------------------------------------------------
-- 2. system_settings
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Active staff can read system settings" ON public.system_settings;
CREATE POLICY "Active staff can read system settings"
  ON public.system_settings FOR SELECT
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "Only admins can modify system settings" ON public.system_settings;
CREATE POLICY "Only admins can modify system settings"
  ON public.system_settings FOR ALL
  USING (public.has_any_role('admin'))
  WITH CHECK (public.has_any_role('admin'));

-- ------------------------------------------------------------------------------
-- 3. courier_companies
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Active staff can view couriers" ON public.courier_companies;
CREATE POLICY "Active staff can view couriers"
  ON public.courier_companies FOR SELECT
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "Only admins can manage couriers" ON public.courier_companies;
CREATE POLICY "Only admins can manage couriers"
  ON public.courier_companies FOR ALL
  USING (public.has_any_role('admin'))
  WITH CHECK (public.has_any_role('admin'));

-- ------------------------------------------------------------------------------
-- 4. customers & customer_addresses
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Active staff can view customers" ON public.customers;
CREATE POLICY "Active staff can view customers"
  ON public.customers FOR SELECT
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "Order roles can create or update customers" ON public.customers;
CREATE POLICY "Order roles can create or update customers"
  ON public.customers FOR INSERT
  WITH CHECK (public.has_any_role('admin', 'supervisor', 'order_staff'));

DROP POLICY IF EXISTS "Order roles can update customers" ON public.customers;
CREATE POLICY "Order roles can update customers"
  ON public.customers FOR UPDATE
  USING (public.has_any_role('admin', 'supervisor', 'order_staff'))
  WITH CHECK (public.has_any_role('admin', 'supervisor', 'order_staff'));

DROP POLICY IF EXISTS "Active staff can view customer addresses" ON public.customer_addresses;
CREATE POLICY "Active staff can view customer addresses"
  ON public.customer_addresses FOR SELECT
  USING (public.is_active_staff());

DROP POLICY IF EXISTS "Order roles can manage customer addresses" ON public.customer_addresses;
CREATE POLICY "Order roles can manage customer addresses"
  ON public.customer_addresses FOR ALL
  USING (public.has_any_role('admin', 'supervisor', 'order_staff'))
  WITH CHECK (public.has_any_role('admin', 'supervisor', 'order_staff'));

-- ------------------------------------------------------------------------------
-- 5. orders (Role-scoped visibility & mutation; no permanent DELETE)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Role-based order read access" ON public.orders;
CREATE POLICY "Role-based order read access"
  ON public.orders FOR SELECT
  USING (
    public.has_any_role('admin', 'supervisor', 'order_staff')
    OR (
      public.has_any_role('dispatch_staff')
      AND order_status IN ('NEW', 'CONFIRMED', 'PROCESSING', 'READY_TO_DISPATCH', 'DISPATCHED', 'DELIVERED', 'RETURNED', 'DELIVERY_FAILED', 'ON_HOLD')
    )
    OR (
      public.has_any_role('delivery_manager')
      AND order_status IN ('READY_TO_DISPATCH', 'DISPATCHED', 'DELIVERED', 'RETURNED', 'DELIVERY_FAILED')
    )
  );

DROP POLICY IF EXISTS "Order roles can insert orders" ON public.orders;
CREATE POLICY "Order roles can insert orders"
  ON public.orders FOR INSERT
  WITH CHECK (public.has_any_role('admin', 'supervisor', 'order_staff'));

DROP POLICY IF EXISTS "Authorized staff can update orders" ON public.orders;
CREATE POLICY "Authorized staff can update orders"
  ON public.orders FOR UPDATE
  USING (public.has_any_role('admin', 'supervisor', 'order_staff'))
  WITH CHECK (public.has_any_role('admin', 'supervisor', 'order_staff'));

-- ------------------------------------------------------------------------------
-- 6. order_status_history (Read by authorized staff; append-only via RPC)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Active staff can view order status history" ON public.order_status_history;
CREATE POLICY "Active staff can view order status history"
  ON public.order_status_history FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o WHERE o.id = order_status_history.order_id
    )
  );

-- ------------------------------------------------------------------------------
-- 7. payment_transactions
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Authorized staff can view payment transactions" ON public.payment_transactions;
CREATE POLICY "Authorized staff can view payment transactions"
  ON public.payment_transactions FOR SELECT
  USING (
    public.has_any_role('admin', 'supervisor', 'order_staff', 'delivery_manager')
  );

-- ------------------------------------------------------------------------------
-- 8. return_records
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Active staff can view return records" ON public.return_records;
CREATE POLICY "Active staff can view return records"
  ON public.return_records FOR SELECT
  USING (public.is_active_staff());

-- ------------------------------------------------------------------------------
-- 9. staff_activity_logs
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Supervisors and admins view all activity logs; others view own" ON public.staff_activity_logs;
CREATE POLICY "Supervisors and admins view all activity logs; others view own"
  ON public.staff_activity_logs FOR SELECT
  USING (
    public.has_any_role('admin', 'supervisor')
    OR (public.is_active_staff() AND staff_id = auth.uid())
  );

DROP POLICY IF EXISTS "Active staff can insert own activity logs" ON public.staff_activity_logs;
CREATE POLICY "Active staff can insert own activity logs"
  ON public.staff_activity_logs FOR INSERT
  WITH CHECK (public.is_active_staff() AND staff_id = auth.uid());

-- ------------------------------------------------------------------------------
-- 10. website_order_imports
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Admins and supervisors view website import logs" ON public.website_order_imports;
CREATE POLICY "Admins and supervisors view website import logs"
  ON public.website_order_imports FOR SELECT
  USING (public.has_any_role('admin', 'supervisor'));

-- ------------------------------------------------------------------------------
-- 11. courier_export_batches
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Dispatch, supervisors, and admins view export batches" ON public.courier_export_batches;
CREATE POLICY "Dispatch, supervisors, and admins view export batches"
  ON public.courier_export_batches FOR SELECT
  USING (public.has_any_role('admin', 'supervisor', 'dispatch_staff'));
