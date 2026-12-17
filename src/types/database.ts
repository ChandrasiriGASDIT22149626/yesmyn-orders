export type StaffRole =
  | "admin"
  | "supervisor"
  | "order_staff"
  | "dispatch_staff"
  | "delivery_manager";

export type OrderSource =
  | "website"
  | "facebook"
  | "instagram"
  | "whatsapp"
  | "other";

export type IntakeType = "manual" | "auto_import";

export type OrderSize = "XS" | "S" | "M" | "L" | "XL" | "XXL" | "Custom";

export type OrderStatus =
  | "NEW"
  | "CONFIRMED"
  | "PROCESSING"
  | "READY_TO_DISPATCH"
  | "DISPATCHED"
  | "DELIVERED"
  | "RETURNED"
  | "CANCELLED"
  | "ON_HOLD"
  | "DELIVERY_FAILED";

export type PaymentMethod = "COD" | "BANK_TRANSFER" | "CASH" | "OTHER";

export type PaymentStatus =
  | "PAID"
  | "UNPAID"
  | "PARTIALLY_PAID"
  | "VERIFICATION_PENDING"
  | "REFUNDED";

export interface StaffProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: StaffRole;
  is_active: boolean;
  last_login_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SystemSettings {
  id: number;
  business_name: string;
  business_phone: string | null;
  business_address: string | null;
  currency_code: string;
  timezone: string;
  order_prefix: string;
  default_delivery_fee: number;
  allow_supervisor_payment_confirm: boolean;
  website_integration_enabled: boolean;
  updated_by: string | null;
  updated_at: string;
}

export interface CourierExportPreferences {
  include_cod_column?: boolean;
  include_tracking_column?: boolean;
  include_notes_column?: boolean;
  sheet_title?: string;
}

export interface CourierApiConfig {
  enabled?: boolean;
  provider_type?: string;
  endpoint_url?: string | null;
}

export interface CourierCompany {
  id: string;
  name: string;
  code: string;
  contact_number: string | null;
  service_info: string | null;
  is_active: boolean;
  export_preferences: CourierExportPreferences;
  api_config: CourierApiConfig;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Customer {
  id: string;
  full_name: string;
  phone: string;
  alt_phone: string | null;
  email: string | null;
  notes: string | null;
  total_orders: number;
  total_purchase_value: number;
  last_order_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  addresses?: CustomerAddress[];
}

export interface CustomerAddress {
  id: string;
  customer_id: string;
  label: string;
  address_line: string;
  city: string;
  district: string;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface OrderItemRecord {
  id: string;
  product_code: string;
  product_name: string;
  size: OrderSize;
  size_label?: string | null;
  colour: string | null;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface OrderRecord {
  id: string;
  order_number: string;
  submission_token: string | null;
  order_source: OrderSource;
  intake_type: IntakeType;
  external_order_id: string | null;
  customer_id: string;
  customer_address_id: string | null;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  city: string;
  district: string;
  product_code: string;
  product_name: string | null;
  size: OrderSize;
  custom_size_details: string | null;
  colour?: string | null;
  quantity: number;
  items?: OrderItemRecord[];
  product_subtotal: number;
  discount: number;
  delivery_fee: number;
  grand_total: number;
  amount_paid: number;
  outstanding_balance: number;
  cod_collection_amount: number;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  payment_reference: string | null;
  payment_proof_url: string | null;
  payment_confirmation_date: string | null;
  payment_confirmed_by: string | null;
  order_status: OrderStatus;
  order_date: string;
  expected_dispatch_date: string;
  courier_id: string | null;
  courier_name: string | null;
  tracking_number: string | null;
  courier_reference_number: string | null;
  dispatched_at: string | null;
  delivered_at: string | null;
  returned_at: string | null;
  cancelled_at: string | null;
  last_exported_at: string | null;
  export_count: number;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderStatusHistoryItem {
  id: string;
  order_id: string;
  previous_status: OrderStatus | null;
  new_status: OrderStatus;
  is_restore: boolean;
  notes: string | null;
  changed_by: string | null;
  changed_at: string;
  changer_profile?: { full_name: string; role: StaffRole } | null;
}

export interface PaymentTransaction {
  id: string;
  order_id: string;
  amount: number;
  transaction_type: "PAYMENT" | "REFUND" | "ADJUSTMENT";
  payment_method: PaymentMethod;
  payment_status_after: PaymentStatus;
  reference_number: string | null;
  proof_url: string | null;
  notes: string | null;
  recorded_by: string | null;
  confirmed_by: string | null;
  transaction_date: string;
  recorder_profile?: { full_name: string } | null;
}

export interface ReturnRecord {
  id: string;
  order_id: string;
  return_reason: string;
  return_date: string;
  return_notes: string | null;
  courier_id: string | null;
  courier_name: string | null;
  is_active: boolean;
  restored_at: string | null;
  restored_by: string | null;
  recorded_by: string | null;
  created_at: string;
}

export interface StaffActivityLog {
  id: string;
  staff_id: string | null;
  staff_name: string | null;
  action_type: string;
  entity_type: string;
  entity_id: string | null;
  order_id: string | null;
  order_number: string | null;
  description: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface WebsiteOrderImport {
  id: string;
  order_source: OrderSource;
  external_order_id: string;
  payload_hash: string;
  raw_payload: Record<string, unknown>;
  import_status: "imported" | "duplicate" | "failed";
  order_id: string | null;
  error_message: string | null;
  created_at: string;
}

export interface CourierExportBatch {
  id: string;
  dispatch_date: string;
  courier_id: string | null;
  courier_name: string;
  file_name: string;
  order_count: number;
  order_ids: string[];
  exported_by: string | null;
  exported_at: string;
}

export type StockMovementType =
  | "INITIAL"
  | "MANUAL_ADD"
  | "MANUAL_SET"
  | "ORDER_ALLOCATE"
  | "ORDER_RELEASE"
  | "ADJUSTMENT";

export type ProductionReqStatus =
  | "OPEN"
  | "PARTIALLY_ASSIGNED"
  | "FULFILLED"
  | "CANCELLED";

export type JobSheetStatus = "PENDING" | "IN_PRODUCTION" | "COMPLETED";

export interface StockItemRecord {
  id: string;
  style_code: string;
  style_key: string;
  product_name: string;
  size: string;
  size_key: string;
  colour: string;
  colour_key: string;
  available_quantity: number;
  allocated_quantity?: number;
  shortage_quantity?: number;
  notes: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StockMovementRecord {
  id: string;
  stock_item_id: string;
  movement_type: StockMovementType;
  quantity_delta: number;
  previous_qty: number;
  new_qty: number;
  order_id: string | null;
  order_number: string | null;
  notes: string | null;
  actor_id: string | null;
  actor_name: string | null;
  created_at: string;
}

export interface ProductionRequirementRecord {
  id: string;
  order_id: string;
  order_item_id: string;
  order_number: string;
  product_name: string;
  style_code: string;
  style_key: string;
  size: string;
  size_key: string;
  colour: string;
  colour_key: string;
  required_qty: number;
  allocated_qty: number;
  shortage_qty: number;
  assigned_qty: number;
  unassigned_qty: number;
  status: ProductionReqStatus;
  created_at: string;
  updated_at: string;
}

export interface ProductionGroupedItem {
  groupKey: string;
  product_name: string;
  style_code: string;
  style_key: string;
  size: string;
  size_key: string;
  colour: string;
  colour_key: string;
  total_required_qty: number;
  total_allocated_qty: number;
  total_shortage_qty: number;
  total_assigned_qty: number;
  total_unassigned_qty: number;
  order_count: number;
  order_numbers: string[];
}

export interface JobSheetItemRecord {
  id: string;
  job_sheet_id: string;
  product_name: string;
  style_code: string;
  style_key: string;
  size: string;
  size_key: string;
  colour: string;
  colour_key: string;
  quantity: number;
  sort_order: number;
}

export interface JobSheetRecord {
  id: string;
  job_sheet_number: string;
  generated_date: string;
  total_quantity: number;
  product_count: number;
  status: JobSheetStatus;
  prepared_by: string | null;
  checked_by: string | null;
  approved_by: string | null;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  items?: JobSheetItemRecord[];
}
