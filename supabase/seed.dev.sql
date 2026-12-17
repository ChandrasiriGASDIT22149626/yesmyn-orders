-- ==============================================================================
-- YESMYN Clothing Order Management System
-- DEVELOPMENT / STAGING SEED ONLY (Never run on production business databases!)
-- ==============================================================================
-- This script optionally seeds common Sri Lankan courier companies for dev/testing.
-- In production, Admins add courier companies directly via /couriers.

INSERT INTO public.courier_companies (name, code, contact_number, service_info, is_active)
VALUES
  ('Domex Courier', 'DOMEX', '0117755555', 'Islandwide next-day & COD express delivery', TRUE),
  ('Koombiyo Delivery', 'KOOMBIYO', '0117886886', 'E-commerce COD & parcel tracking across Sri Lanka', TRUE),
  ('Pronto Lanka', 'PRONTO', '0112500500', 'Standard & express garment courier service', TRUE),
  ('Fardar Express', 'FARDAR', '0112445566', 'Islandwide cash-on-delivery parcel network', TRUE)
ON CONFLICT (code) DO NOTHING;
