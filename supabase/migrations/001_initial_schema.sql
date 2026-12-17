-- ==============================================================================
-- YESMYN Clothing Order Management System
-- Migration 001: Core Database Schema, Enums, Tables, and Indexes
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. Enumerated Types
-- ------------------------------------------------------------------------------

DO $$ BEGIN
  CREATE TYPE public.staff_role AS ENUM (
    'admin',
    'supervisor',
    'order_staff',
    'dispatch_staff',
    'delivery_manager'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.order_source AS ENUM (
    'website',
    'facebook',
    'instagram',
    'whatsapp',
    'other'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.intake_type AS ENUM (
    'manual',
    'auto_import'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.order_size AS ENUM (
    'XS',
    'S',
    'M',
    'L',
    'XL',
    'XXL',
    'Custom'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.order_status AS ENUM (
    'NEW',
    'CONFIRMED',
    'PROCESSING',
    'READY_TO_DISPATCH',
    'DISPATCHED',
    'DELIVERED',
    'RETURNED',
    'CANCELLED',
    'ON_HOLD',
    'DELIVERY_FAILED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_method AS ENUM (
    'COD',
    'BANK_TRANSFER',
    'CASH',
    'OTHER'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_status AS ENUM (
    'PAID',
    'UNPAID',
    'PARTIALLY_PAID',
    'VERIFICATION_PENDING',
    'REFUNDED'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ------------------------------------------------------------------------------
-- 2. Sequential Order Number Generator (YES-000001)
-- ------------------------------------------------------------------------------

CREATE SEQUENCE IF NOT EXISTS public.order_number_seq
  START WITH 1
  INCREMENT BY 1
  NO MINVALUE
  NO MAXVALUE
  CACHE 1;

CREATE OR REPLACE FUNCTION public.generate_yesmyn_order_number()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_num BIGINT;
  prefix TEXT;
BEGIN
  SELECT COALESCE(order_prefix, 'YES-') INTO prefix
  FROM public.system_settings
  WHERE id = 1;

  IF prefix IS NULL THEN
    prefix := 'YES-';
  END IF;

  next_num := nextval('public.order_number_seq');
  RETURN prefix || LPAD(next_num::TEXT, 6, '0');
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. Staff Profiles (linked to auth.users)
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  role public.staff_role NOT NULL DEFAULT 'order_staff',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_is_active ON public.profiles(is_active);

-- ------------------------------------------------------------------------------
-- 4. System Settings (Singleton Row id = 1)
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.system_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  business_name TEXT NOT NULL DEFAULT 'YESMYN',
  business_phone TEXT,
  business_address TEXT,
  currency_code TEXT NOT NULL DEFAULT 'LKR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Colombo',
  order_prefix TEXT NOT NULL DEFAULT 'YES-',
  default_delivery_fee NUMERIC(12, 2) NOT NULL DEFAULT 350.00 CHECK (default_delivery_fee >= 0),
  allow_supervisor_payment_confirm BOOLEAN NOT NULL DEFAULT TRUE,
  website_integration_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.system_settings (id, business_name, currency_code, timezone, order_prefix, default_delivery_fee)
VALUES (1, 'YESMYN', 'LKR', 'Asia/Colombo', 'YES-', 350.00)
ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 5. Multi-Courier Management (courier_companies)
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.courier_companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  contact_number TEXT,
  service_info TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  export_preferences JSONB NOT NULL DEFAULT '{
    "include_cod_column": true,
    "include_tracking_column": true,
    "include_notes_column": false,
    "sheet_title": "YESMYN COURIER DISPATCH"
  }'::JSONB,
  api_config JSONB NOT NULL DEFAULT '{
    "enabled": false,
    "provider_type": "manual",
    "endpoint_url": null
  }'::JSONB,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_courier_companies_active ON public.courier_companies(is_active);

-- ------------------------------------------------------------------------------
-- 6. Customers & Multiple Addresses
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  phone TEXT NOT NULL UNIQUE,
  alt_phone TEXT,
  email TEXT,
  notes TEXT,
  total_orders INTEGER NOT NULL DEFAULT 0,
  total_purchase_value NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  last_order_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_phone ON public.customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_name ON public.customers(full_name);

CREATE TABLE IF NOT EXISTS public.customer_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Primary',
  address_line TEXT NOT NULL,
  city TEXT NOT NULL,
  district TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_addresses_customer_id ON public.customer_addresses(customer_id);

-- ------------------------------------------------------------------------------
-- 7. Orders Table
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE DEFAULT public.generate_yesmyn_order_number(),
  submission_token UUID UNIQUE,

  -- Multi-channel intake
  order_source public.order_source NOT NULL DEFAULT 'whatsapp',
  intake_type public.intake_type NOT NULL DEFAULT 'manual',
  external_order_id TEXT,

  -- Customer & delivery snapshot (linked to normalized customer record)
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  customer_address_id UUID REFERENCES public.customer_addresses(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  delivery_address TEXT NOT NULL,
  city TEXT NOT NULL,
  district TEXT NOT NULL,

  -- Garment / Product details
  product_code TEXT NOT NULL,
  product_name TEXT,
  size public.order_size NOT NULL,
  custom_size_details TEXT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),

  -- Financial details (separate from delivery lifecycle)
  product_subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (product_subtotal >= 0),
  discount NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (discount >= 0),
  delivery_fee NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (delivery_fee >= 0),
  grand_total NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (grand_total >= 0),
  amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (amount_paid >= 0),
  outstanding_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (outstanding_balance >= 0),
  cod_collection_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (cod_collection_amount >= 0),
  payment_method public.payment_method NOT NULL DEFAULT 'COD',
  payment_status public.payment_status NOT NULL DEFAULT 'UNPAID',
  payment_reference TEXT,
  payment_proof_url TEXT,
  payment_confirmation_date TIMESTAMPTZ,
  payment_confirmed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,

  -- Order lifecycle & dispatch logistics
  order_status public.order_status NOT NULL DEFAULT 'NEW',
  order_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Colombo')::DATE,
  expected_dispatch_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Colombo')::DATE,
  courier_id UUID REFERENCES public.courier_companies(id) ON DELETE SET NULL,
  courier_name TEXT,
  tracking_number TEXT,
  courier_reference_number TEXT,

  -- Lifecycle timestamps
  dispatched_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  returned_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,

  -- Export duplicate protection
  last_exported_at TIMESTAMPTZ,
  export_count INTEGER NOT NULL DEFAULT 0,

  notes TEXT,

  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_source_external_id
  ON public.orders(order_source, external_order_id)
  WHERE external_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_order_number ON public.orders(order_number);
CREATE INDEX IF NOT EXISTS idx_orders_order_status ON public.orders(order_status);
CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON public.orders(payment_status);
CREATE INDEX IF NOT EXISTS idx_orders_order_date ON public.orders(order_date DESC);
CREATE INDEX IF NOT EXISTS idx_orders_expected_dispatch_date ON public.orders(expected_dispatch_date);
CREATE INDEX IF NOT EXISTS idx_orders_courier_id ON public.orders(courier_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON public.orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer_phone ON public.orders(customer_phone);
CREATE INDEX IF NOT EXISTS idx_orders_product_code ON public.orders(product_code);
CREATE INDEX IF NOT EXISTS idx_orders_source ON public.orders(order_source);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders(created_at DESC);

-- ------------------------------------------------------------------------------
-- 8. Order Status History (Immutable Audit Trail)
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  previous_status public.order_status,
  new_status public.order_status NOT NULL,
  is_restore BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  changed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_status_history_order_id ON public.order_status_history(order_id, changed_at DESC);

-- ------------------------------------------------------------------------------
-- 9. Payment Transactions History
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  amount NUMERIC(12, 2) NOT NULL,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('PAYMENT', 'REFUND', 'ADJUSTMENT')),
  payment_method public.payment_method NOT NULL,
  payment_status_after public.payment_status NOT NULL,
  reference_number TEXT,
  proof_url TEXT,
  notes TEXT,
  recorded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  confirmed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  transaction_date TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_order_id ON public.payment_transactions(order_id, transaction_date DESC);

-- ------------------------------------------------------------------------------
-- 10. Return Records
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.return_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  return_reason TEXT NOT NULL,
  return_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Colombo')::DATE,
  return_notes TEXT,
  courier_id UUID REFERENCES public.courier_companies(id) ON DELETE SET NULL,
  courier_name TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  restored_at TIMESTAMPTZ,
  restored_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  recorded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_return_records_order_id ON public.return_records(order_id);
CREATE INDEX IF NOT EXISTS idx_return_records_return_date ON public.return_records(return_date DESC);
CREATE INDEX IF NOT EXISTS idx_return_records_is_active ON public.return_records(is_active);

-- ------------------------------------------------------------------------------
-- 11. Staff Activity Logs
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.staff_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  staff_name TEXT,
  action_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  order_number TEXT,
  description TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_activity_logs_staff_id ON public.staff_activity_logs(staff_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_staff_activity_logs_action_type ON public.staff_activity_logs(action_type);
CREATE INDEX IF NOT EXISTS idx_staff_activity_logs_created_at ON public.staff_activity_logs(created_at DESC);

-- ------------------------------------------------------------------------------
-- 12. Website Order Imports Log (Webhook Idempotency & Audit)
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.website_order_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_source public.order_source NOT NULL DEFAULT 'website',
  external_order_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  raw_payload JSONB NOT NULL,
  import_status TEXT NOT NULL CHECK (import_status IN ('imported', 'duplicate', 'failed')),
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_website_order_imports_external ON public.website_order_imports(order_source, external_order_id);
CREATE INDEX IF NOT EXISTS idx_website_order_imports_created_at ON public.website_order_imports(created_at DESC);

-- ------------------------------------------------------------------------------
-- 13. Courier Export Batches (Duplicate Export Prevention & History)
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.courier_export_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_date DATE NOT NULL,
  courier_id UUID REFERENCES public.courier_companies(id) ON DELETE SET NULL,
  courier_name TEXT NOT NULL,
  file_name TEXT NOT NULL,
  order_count INTEGER NOT NULL CHECK (order_count >= 0),
  order_ids UUID[] NOT NULL,
  exported_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  exported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_courier_export_batches_date ON public.courier_export_batches(dispatch_date DESC);
